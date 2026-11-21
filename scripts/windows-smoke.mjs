import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createServer as createTcpServer } from 'node:net';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const fixture = JSON.parse(await readFile(new URL('../packages/core/test/fixtures/fingerprint/golden.json', import.meta.url), 'utf8'));
const key = 'relayprobe-local-smoke-fixture-key';
const calls = [];
let challenge = 0;
const server = createServer(async (request, response) => {
  try {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    assert.equal(request.headers.authorization, `Bearer ${key}`);
    assert.equal(request.url, '/v1/chat/completions');
    const body = JSON.parse(Buffer.concat(chunks).toString());
    const prompt = body.messages[0].content;
    calls.push(prompt);
    const content = body.stream ? fixture.groups[0].outputs[challenge++] :
      prompt.startsWith('Generate an SVG') ? '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>' : 'OK';
    response.writeHead(200, { 'content-type': 'application/json', 'x-request-id': `fixture-${calls.length}` });
    response.end(JSON.stringify({ model: body.model, choices: [{ message: { content }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 50, completion_tokens: 10 } }));
  } catch {
    response.writeHead(400).end();
  }
});

const listen = server => new Promise((resolve, reject) => {
  server.once('error', reject).listen(0, '127.0.0.1', () => resolve(server.address().port));
});
const close = server => new Promise(resolve => server.close(resolve));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const mockPort = await listen(server);
const probePort = createTcpServer();
const debugPort = await listen(probePort);
await close(probePort);
const executable = resolve(process.argv[2] ?? 'apps/desktop/src-tauri/target/release/relayprobe.exe');
const app = spawn(executable, [], { windowsHide: true, env: {
  ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${debugPort}`,
} });
const exit = new Promise(resolve => app.once('close', resolve));
let browser;
let page;
const name = `Local smoke ${Date.now()}`;
let endpointSaved = false;
try {
  const cdp = `http://127.0.0.1:${debugPort}`;
  for (let attempt = 0; attempt < 60; attempt++) {
    if (app.exitCode !== null) throw new Error(`RelayProbe exited with code ${app.exitCode}`);
    if (await fetch(`${cdp}/json/version`).then(result => result.ok).catch(() => false)) break;
    await sleep(250);
  }
  browser = await chromium.connectOverCDP(cdp, { timeout: 10000 });
  const context = browser.contexts()[0];
  for (let attempt = 0; attempt < 30 && !context.pages().length; attempt++) await sleep(250);
  page = context.pages()[0];
  assert.ok(page, 'WebView2 has no page');
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const nav = label => page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: label }).click();
  await page.getByRole('button', { name: '添加端点' }).click();
  await page.getByLabel('名称').fill(name);
  await page.getByLabel('Base URL').fill(`http://127.0.0.1:${mockPort}/v1`);
  await page.getByLabel('标称模型').fill('smoke-model');
  await page.getByLabel('API Key').fill(key);
  await page.getByLabel('允许本机环回 HTTP').check();
  await page.getByRole('button', { name: '保存端点' }).click();
  await page.getByText(name, { exact: true }).waitFor();
  endpointSaved = true;
  await nav('模型指纹');
  await page.getByLabel('目标端点').selectOption({ label: name });
  await page.getByRole('button', { name: '开始指纹检查' }).click();
  assert.equal(calls.length, 0);
  await page.getByRole('button', { name: '确认发送' }).click();
  await page.getByRole('heading', { name: '第 1 轮结果' }).waitFor({ timeout: 25000 });
  assert.equal(calls.length, 3);
  await nav('鹈鹕对照');
  await page.getByLabel('目标端点').selectOption({ label: name });
  await page.getByRole('button', { name: '生成', exact: true }).click();
  await page.getByRole('button', { name: '确认发送' }).click();
  await page.getByTitle('SVG 安全预览').contentFrame().locator('circle').waitFor();
  assert.equal(calls.length, 4);
  assert.equal(calls[3], 'Generate an SVG of a pelican riding a bicycle');
  await nav('计费核验');
  await page.getByLabel('目标端点').selectOption({ label: name });
  await page.getByLabel('本地分词器').selectOption('cl100k_base');
  await page.getByRole('button', { name: '开始核验' }).click();
  await page.getByRole('button', { name: '确认发送' }).click();
  await page.getByText('实扣未核验', { exact: true }).waitFor();
  assert.equal(calls.length, 7);
  await nav('报告');
  await page.getByLabel('模块').selectOption('billing');
  await page.getByRole('button', { name: new RegExp(name) }).click();
  await page.getByRole('heading', { name: '运行详情' }).waitFor();
  assert.deepEqual(errors, []);
  const screenshot = process.env.RELAYPROBE_SMOKE_SCREENSHOT;
  if (screenshot) await page.screenshot({ path: screenshot, fullPage: true });
  console.log('Packaged WebView2 passed the fingerprint, Pelican, billing and report flows (7 loopback requests).');
} catch (error) {
  if (page) console.error((await page.locator('body').innerText({ timeout: 1000 }).catch(() => '')).slice(0, 2000));
  throw error;
} finally {
  try {
    if (endpointSaved && page) {
      await page.getByRole('navigation').getByRole('button', { name: '工作台' }).click();
      page.once('dialog', dialog => void dialog.accept());
      const row = page.locator('.endpoint-row').filter({ hasText: name });
      await row.getByRole('button', { name: '删除端点' }).click();
      await row.waitFor({ state: 'hidden', timeout: 3000 });
    }
  } finally {
    await browser?.close().catch(() => {});
    app.kill();
    await exit;
    await close(server);
  }
}
