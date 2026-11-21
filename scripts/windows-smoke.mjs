import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createServer as createTcpServer } from 'node:net';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium } from '@playwright/test';

const fixture = JSON.parse(await readFile(new URL('../packages/core/test/fixtures/fingerprint/golden.json', import.meta.url), 'utf8'));
const key = 'relayprobe-local-smoke-fixture-key';
const calls = [];
let challenge = 0;
let stall = false;
const server = createServer(async (request, response) => {
  try {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    assert.equal(request.headers.authorization, `Bearer ${key}`);
    assert.equal(request.url, '/v1/chat/completions');
    const body = JSON.parse(Buffer.concat(chunks).toString());
    const prompt = body.messages[0].content;
    calls.push(prompt);
    if (stall) return;
    const content = body.stream ? fixture.groups[0].outputs[challenge++] :
      prompt.startsWith('Generate an SVG') ? '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>' : 'OK';
    response.writeHead(200, { 'content-type': body.stream ? 'text/event-stream' : 'application/json', 'x-request-id': `fixture-${calls.length}` });
    const usage = { prompt_tokens: 50, completion_tokens: 10 };
    if (body.stream) {
      const chunk = { model: body.model, choices: [{ index: 0, delta: { content }, finish_reason: 'stop' }], usage };
      response.end(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`);
    } else {
      response.end(JSON.stringify({ model: body.model, choices: [{ message: { content }, finish_reason: 'stop' }], usage }));
    }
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
const serial = process.env.RELAYPROBE_ANDROID_SERIAL;
const androidPackage = 'com.relayprobe.desktop';
const androidActivity = `${androidPackage}/.MainActivity`;
const adb = (...args) => execFileSync(process.env.RELAYPROBE_ADB ?? 'adb', ['-s', serial, ...args], { encoding: 'utf8' }).trim();
const launchAndroid = () => adb('shell', 'am', 'start', '-n', androidActivity);
function tapAndroidNode(matcher) {
  const xml = adb('exec-out', 'uiautomator', 'dump', '/dev/tty');
  const node = xml.match(/<node\b[^>]*>/g)?.find(tag => matcher.test(tag));
  const bounds = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node ?? '');
  if (!bounds) return false;
  const [, left, top, right, bottom] = bounds.map(Number);
  adb('shell', 'input', 'tap', `${(left + right) >> 1}`, `${(top + bottom) >> 1}`);
  return true;
}
async function waitFor(condition, description) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const value = await condition();
    if (value) return value;
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${description}`);
}
const executable = resolve(process.argv[2] ?? 'apps/desktop/src-tauri/target/release/relayprobe.exe');
const app = serial ? null : spawn(executable, [], { windowsHide: true, env: {
  ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${debugPort}`,
} });
const exit = app && new Promise(resolve => app.once('close', resolve));
let browser;
let page;
let forwarded = false;
let reversed = false;
const name = `Local smoke ${Date.now()}`;
let endpointSaved = false;
try {
  const cdp = `http://127.0.0.1:${debugPort}`;
  if (serial) {
    adb('reverse', `tcp:${mockPort}`, `tcp:${mockPort}`);
    reversed = true;
    launchAndroid();
    const pid = await waitFor(() => {
      try { return adb('shell', 'pidof', '-s', androidPackage); } catch { return null; }
    }, 'Android app process');
    adb('forward', `tcp:${debugPort}`, `localabstract:webview_devtools_remote_${pid}`);
    forwarded = true;
  }
  await waitFor(async () => {
    if (app && app.exitCode !== null) throw new Error(`RelayProbe exited with code ${app.exitCode}`);
    return fetch(`${cdp}/json/version`).then(result => result.ok).catch(() => false);
  }, 'WebView debugger');
  browser = await chromium.connectOverCDP(cdp, { timeout: 10000, noDefaults: Boolean(serial) });
  const context = browser.contexts()[0];
  for (let attempt = 0; attempt < 30 && !context.pages().length; attempt++) await sleep(250);
  page = context.pages()[0];
  assert.ok(page, 'WebView2 has no page');
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const nav = label => page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: label }).click();
  if (serial) {
    await nav('工作台');
    const layout = await page.locator('.main-nav').evaluate(element => ({
      bottom: element.getBoundingClientRect().bottom,
      height: innerHeight,
      width: innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }));
    assert.equal(layout.width, layout.scrollWidth);
    assert.ok(layout.height - layout.bottom <= 8);
    await page.getByRole('button', { name: '添加端点' }).click();
    await page.keyboard.press('Tab');
    for (let attempt = 0; attempt < 3 && await page.getByRole('dialog').isVisible(); attempt++) {
      adb('shell', 'input', 'keyevent', '4');
      await sleep(500);
    }
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
  }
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
  if (serial) {
    const temporary = await mkdtemp(join(tmpdir(), 'relayprobe-csv-'));
    const csv = 'relayprobe-smoke-charges.csv';
    const remote = `/sdcard/Download/${csv}`;
    try {
      await writeFile(join(temporary, csv), 'timestamp,amount,currency,request_id\n2026-11-22T00:00:00Z,0.123,USD,fixture-5\n');
      adb('push', join(temporary, csv), remote);
      await page.locator('input[type=file]').click({ noWaitAfter: true });
      await waitFor(() => tapAndroidNode(/text="relayprobe-smoke-charges\.csv"/), 'CSV in system picker');
      await page.getByText('扣款无法归因', { exact: true }).waitFor();
    } finally {
      adb('shell', 'rm', '-f', remote);
      await rm(temporary, { recursive: true, force: true });
    }
  }
  await nav('报告');
  await page.getByLabel('模块').selectOption('billing');
  await page.getByRole('button', { name: new RegExp(name) }).click();
  await page.getByRole('heading', { name: '运行详情' }).waitFor();
  if (serial) {
    for (const [format, extension] of [['JSON', 'json'], ['Markdown', 'md']]) {
      await page.getByLabel('导出格式').selectOption({ label: format });
      await page.getByRole('button', { name: '导出报告' }).click();
      await waitFor(() => tapAndroidNode(/resource-id="(?:android:id\/button1|[^"]*:id\/action_menu_save)"/), `${extension} system save button`);
      await page.getByText('报告已导出', { exact: true }).waitFor();
    }
    adb('shell', 'input', 'keyevent', '4');
    await page.getByRole('heading', { name: '运行详情' }).waitFor({ state: 'hidden' });
    await nav('计费核验');
    await page.getByLabel('目标端点').selectOption({ label: name });
    await page.getByRole('button', { name: '开始核验' }).click();
    stall = true;
    await page.getByRole('button', { name: '确认发送' }).click();
    await waitFor(() => calls.length === 8, 'in-flight billing request');
    adb('shell', 'input', 'keyevent', '3');
    await sleep(600);
    launchAndroid();
    await page.getByText(`${name} · 已取消`).waitFor();
    assert.equal(calls.length, 8, 'resuming must not send the other two billing probes');
  }
  assert.deepEqual(errors, []);
  const screenshot = process.env.RELAYPROBE_SMOKE_SCREENSHOT;
  if (screenshot) await page.screenshot({ path: screenshot, fullPage: true });
  console.log(`Packaged ${serial ? 'Android WebView' : 'WebView2'} passed fingerprint, Pelican, billing and reports (${calls.length} loopback requests).`);
} catch (error) {
  if (page) console.error((await page.locator('body').innerText({ timeout: 1000 }).catch(() => '')).slice(0, 2000));
  throw error;
} finally {
  try {
    if (endpointSaved && page) {
      if (serial) launchAndroid();
      await page.getByRole('navigation').getByRole('button', { name: '工作台' }).click();
      const row = page.locator('.endpoint-row').filter({ hasText: name });
      await row.getByRole('button', { name: '删除端点' }).click();
      await page.getByRole('dialog', { name: '删除端点' }).getByRole('button', { name: '确认删除' }).click();
      await row.waitFor({ state: 'hidden' });
    }
  } catch (cleanupError) {
    console.error('Could not remove the smoke-test endpoint:', cleanupError.message);
    process.exitCode = 1;
  } finally {
    await browser?.close().catch(() => {});
    if (app) {
      app.kill();
      await exit;
    } else {
      if (forwarded) adb('forward', '--remove', `tcp:${debugPort}`);
      if (reversed) adb('reverse', '--remove', `tcp:${mockPort}`);
    }
    server.closeAllConnections();
    await close(server);
  }
}
