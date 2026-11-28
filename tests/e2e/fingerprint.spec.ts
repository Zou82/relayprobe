import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const golden = JSON.parse(readFileSync(
  new URL('../../packages/core/test/fixtures/fingerprint/golden.json', import.meta.url), 'utf8',
)) as { groups: Array<{ outputs: string[] }> };

async function addEndpoint(page: Page, model = 'fixture-model') {
  await page.getByRole('button', { name: '工作台', exact: true }).first().click();
  await page.getByRole('button', { name: '添加端点' }).click();
  await page.getByLabel('名称').fill('Fingerprint Fixture');
  await page.getByLabel('Base URL').fill('https://fixture.example/v1');
  await page.getByLabel('标称模型').fill(model);
  await page.getByLabel('API Key').fill('fixture-key');
  await page.getByRole('button', { name: '保存端点' }).click();
  await expect(page.getByRole('article').getByText('Fingerprint Fixture', { exact: true })).toBeVisible();
  await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '模型指纹' }).click();
  await page.getByLabel('目标端点').selectOption({ label: 'Fingerprint Fixture' });
}

async function confirmFirstRound(page: Page) {
  await page.getByRole('button', { name: '开始指纹检查' }).click();
  await page.getByRole('dialog', { name: '确认指纹请求' }).getByRole('button', { name: '确认发送' }).click();
}

async function stubFingerprintRequests(page: Page, failAfterFirst = false, latencyMs = 0, gated = false) {
  await page.evaluate(async ({ groups, failAfterFirst, latencyMs, gated }) => {
    const fixtureModule = '/src/platform/browser-fixtures.ts';
    const { browserPlatform } = await import(fixtureModule);
    const fixture = { requests: 0, release: [] as (() => void)[] };
    const extendedOutput = Array.from({ length: 200 }, (_, index) => (index * 137) % 355 + 1).join(', ');
    Object.assign(window, { fingerprintFixture: fixture });
    browserPlatform.request = async () => {
      const index = fixture.requests++;
      if (failAfterFirst && index > 0) throw new Error('timeout');
      if (gated) await new Promise<void>(resolve => { fixture.release[index] = resolve; });
      if (latencyMs) await new Promise(resolve => setTimeout(resolve, latencyMs));
      const text = groups[Math.floor(index / 3)]?.outputs[index % 3] ?? extendedOutput;
      return {
        status: 200, mediaType: 'application/json', bodyText: JSON.stringify({
          model: 'fixture-reported-model', choices: [{ message: { content: text }, finish_reason: 'stop' }],
        }),
      };
    };
  }, { groups: golden.groups, failAfterFirst, latencyMs, gated });
  return () => page.evaluate(() => (window as Window & { fingerprintFixture: { requests: number } }).fingerprintFixture.requests);
}

test('fingerprint keeps dispatching queued requests offscreen and restores the same progress and result', async ({ page }) => {
  await page.goto('/');
  const countRequests = await stubFingerprintRequests(page, false, 0, true);
  await addEndpoint(page, 'claude-haiku-4.5');
  await page.getByLabel('挑战组数').fill('4');
  await confirmFirstRound(page);
  await expect.poll(countRequests).toBe(3);
  const nav = page.getByRole('navigation', { name: '主导航' });
  const openFingerprint = () => nav.getByRole('button', { name: '模型指纹' }).click();
  const openPelican = () => nav.getByRole('button', { name: '鹈鹕对照' }).click();
  const release = (indices: number[]) => page.evaluate(list => {
    const { fingerprintFixture } = window as Window & { fingerprintFixture: { release: (() => void)[] } };
    list.forEach(index => fingerprintFixture.release[index]());
  }, indices);
  await openPelican();
  await expect(nav.getByRole('button', { name: '模型指纹，运行中' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '请求进度' })).toHaveCount(0);
  await release([0]);
  await expect.poll(countRequests).toBe(4);
  await openFingerprint();
  await expect(page.getByRole('button', { name: '取消运行' })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'query-01' })).toContainText('已收到');
  await expect(page.getByRole('listitem').filter({ hasText: 'query-04' })).toContainText('请求中');

  await openPelican();
  await release([1, 2, 3]);
  await nav.getByRole('button', { name: '报告' }).click();
  await expect(page.getByRole('button', { name: /Fingerprint Fixture.*模型指纹/ })).toBeVisible();
  await openFingerprint();
  await expect(page.getByRole('heading', { name: '第 1 轮结果' })).toBeVisible();
  await expect(page.getByText('4 / 4 · 完整样本', { exact: true })).toBeVisible();
  expect(await countRequests()).toBe(4);
});

async function stubChangingFingerprintRequests(page: Page) {
  await page.evaluate(async ({ outputs }) => {
    const { browserPlatform } = await import('/src/platform/browser-fixtures.ts');
    const fixture = { requests: 0 };
    Object.assign(window, { fingerprintFixture: fixture });
    browserPlatform.request = async () => {
      const text = outputs[fixture.requests++];
      return {
        status: 200, mediaType: 'application/json', bodyText: JSON.stringify({
          model: 'fixture-reported-model', choices: [{ message: { content: text }, finish_reason: 'stop' }],
        }),
      };
    };
  }, { outputs: [golden.groups[0].outputs[0], golden.groups[1].outputs[0]] });
}

test('a first round and a retest both wait for separate confirmation', async ({ page }) => {
  await page.goto('/');
  const countRequests = await stubFingerprintRequests(page);
  await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '模型指纹' }).click();
  await expect(page.getByText('尚无端点')).toBeVisible();
  await addEndpoint(page, 'claude-haiku-4.5');
  expect(await countRequests()).toBe(0);
  await page.getByRole('button', { name: '开始指纹检查' }).click();
  const preview = page.getByRole('dialog', { name: '确认指纹请求' });
  await expect(preview.getByText('fixture.example', { exact: true })).toBeVisible();
  await expect(preview.getByText('未知', { exact: true })).toBeVisible();
  await preview.getByRole('button', { name: '返回' }).click();
  await expect(page.getByRole('heading', { name: '请求进度' })).toHaveCount(0);
  expect(await countRequests()).toBe(0);
  await confirmFirstRound(page);
  await expect(page.getByText('与标称一致', { exact: true })).toBeVisible();
  await expect(page.getByRole('group', { name: '首位候选' })).toContainText('>99.9%');
  expect(await countRequests()).toBe(3);
  await page.getByRole('button', { name: '发起第二轮复测' }).click();
  await expect(preview.getByText('第 2 轮', { exact: true })).toBeVisible();
  await preview.getByRole('button', { name: '返回' }).click();
  await expect(page.getByRole('heading', { name: '第 2 轮结果' })).toHaveCount(0);
  expect(await countRequests()).toBe(3);
  await page.getByRole('button', { name: '发起第二轮复测' }).click();
  await preview.getByRole('button', { name: '确认发送' }).click();
  await expect(page.getByText('多轮结果不稳定', { exact: true })).toBeVisible();
  expect(await countRequests()).toBe(6);
});

test('an uncalibrated retest surfaces a changed top candidate as unstable', async ({ page }) => {
  await page.goto('/');
  await stubChangingFingerprintRequests(page);
  await addEndpoint(page);
  await page.getByLabel('挑战组数').fill('1');
  await confirmFirstRound(page);
  const first = page.locator('[aria-label="第 1 轮结果"]');
  await expect(first.getByText('相对匹配度 · 未校准', { exact: true })).toBeVisible();
  const firstCandidate = await first.getByRole('group', { name: '首位候选' }).getByRole('heading').innerText();

  await page.getByRole('button', { name: '发起第二轮复测' }).click();
  await page.getByRole('dialog', { name: '确认指纹请求' }).getByRole('button', { name: '确认发送' }).click();
  const second = page.locator('[aria-label="第 2 轮结果"]');
  await expect(second.getByText('多轮结果不稳定', { exact: true })).toBeVisible();
  await expect(second.getByRole('group', { name: '首位候选' }).getByRole('heading')).not.toHaveText(firstCandidate);
  await expect(second.getByRole('group', { name: '首位候选' })).toContainText('%');
});

test('one selected challenge sends one request and returns an uncalibrated ranking', async ({ page }) => {
  await page.goto('/');
  const countRequests = await stubFingerprintRequests(page);
  await addEndpoint(page);
  await page.getByLabel('挑战组数').fill('1');
  await page.getByRole('button', { name: '开始指纹检查' }).click();
  const preview = page.getByRole('dialog', { name: '确认指纹请求' });
  await expect(preview.getByText('1 次', { exact: true })).toBeVisible();
  await preview.getByRole('button', { name: '确认发送' }).click();
  await expect(page.getByText('相对匹配度 · 未校准', { exact: true })).toBeVisible();
  await expect(page.getByText('1 / 1 · 完整样本', { exact: true })).toBeVisible();
  await expect(page.getByRole('group', { name: '首位候选' })).toContainText(/\d+\.\d%/);
  const others = page.getByRole('list', { name: '其他候选' }).getByRole('listitem');
  await expect(others).toHaveCount(4);
  for (const candidate of await others.all()) await expect(candidate).toContainText(/\d+\.\d%/);
  expect(await countRequests()).toBe(1);
});

test('the 50-challenge upper bound is selectable and frozen before confirmation', async ({ page }) => {
  await page.goto('/');
  const countRequests = await stubFingerprintRequests(page);
  await addEndpoint(page);
  const count = page.getByLabel('挑战组数');
  await expect(count).toHaveAttribute('max', '50');
  await count.fill('50');
  await page.getByRole('button', { name: '开始指纹检查' }).click();
  const preview = page.getByRole('dialog', { name: '确认指纹请求' });
  await expect(preview.getByText('50 次', { exact: true })).toBeVisible();
  await expect(preview.getByText(/query-01.*query-50/)).toBeVisible();
  await preview.getByRole('button', { name: '返回' }).click();
  expect(await countRequests()).toBe(0);
});

test('30 selected challenges aggregate rankings and fit a 360px viewport', async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const countRequests = await stubFingerprintRequests(page);
  await addEndpoint(page);
  await page.getByLabel('挑战组数').fill('30');
  await page.getByRole('button', { name: '开始指纹检查' }).click();
  const preview = page.getByRole('dialog', { name: '确认指纹请求' });
  await expect(preview.getByText('30 次', { exact: true })).toBeVisible();
  await preview.getByRole('button', { name: '确认发送' }).click();
  const result = page.locator('[aria-label="第 1 轮结果"]');
  await expect(result.getByText('相对匹配度 · 未校准', { exact: true })).toBeVisible({ timeout: 40_000 });
  await expect(result.getByText('30 / 30 · 完整样本', { exact: true })).toBeVisible();
  await expect(result.getByText(/描述性稳定性/)).toBeVisible();
  await expect(result.getByRole('group', { name: '首位候选' })).toContainText('%');
  await expect(page.locator('.fingerprint-requests li')).toHaveCount(30);
  expect(await countRequests()).toBe(30);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  await result.screenshot({ path: testInfo.outputPath('fingerprint-result-360.png') });
});

test('endpoint fingerprint concurrency persists after editing', async ({ page }) => {
  await page.goto('/');
  await addEndpoint(page);
  await page.getByRole('button', { name: '工作台', exact: true }).first().click();
  await page.getByRole('button', { name: '编辑端点' }).click();
  const concurrency = page.getByLabel('指纹并发数');
  await expect(concurrency).toHaveValue('3');
  await concurrency.fill('7');
  await page.getByRole('button', { name: '保存端点' }).click();
  await page.getByRole('button', { name: '编辑端点' }).click();
  await expect(page.getByLabel('指纹并发数')).toHaveValue('7');
});

test('partial transport failure keeps the sample ranking without calibration', async ({ page }) => {
  await page.goto('/');
  const countRequests = await stubFingerprintRequests(page, true);
  await addEndpoint(page);
  await confirmFirstRound(page);
  await expect(page.getByText('部分完成', { exact: true })).toBeVisible();
  await expect(page.getByText('相对匹配度 · 未校准', { exact: true })).toBeVisible();
  await expect(page.getByRole('group', { name: '首位候选' })).toContainText('%');
  await expect(page.getByText('协议回显：fixture-reported-model', { exact: true })).toBeVisible();
  expect(await countRequests()).toBe(3);
});

test('cancellation leaves settled progress and fits long model identifiers in a narrow view', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await stubFingerprintRequests(page, false, 1000);
  await addEndpoint(page, `provider/${'long-model-name'.repeat(12)}`);
  await confirmFirstRound(page);
  await expect(page.getByText('请求中', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: '取消运行' }).click();
  await expect(page.getByRole('heading', { name: '第 1 轮结果' })).toBeVisible();
  await expect(page.getByText('已取消', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('group', { name: '首位候选' })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  await page.screenshot({ path: testInfo.outputPath('fingerprint-narrow.png'), fullPage: true });
});
