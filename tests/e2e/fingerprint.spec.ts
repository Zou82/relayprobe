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
  await expect(page.getByText('Fingerprint Fixture', { exact: true })).toBeVisible();
  await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '模型指纹' }).click();
  await page.getByLabel('目标端点').selectOption({ label: 'Fingerprint Fixture' });
}

async function confirmFirstRound(page: Page) {
  await page.getByRole('button', { name: '开始指纹检查' }).click();
  await page.getByRole('dialog', { name: '确认指纹请求' }).getByRole('button', { name: '确认发送' }).click();
}

async function stubFingerprintRequests(page: Page, failAfterFirst = false) {
  await page.evaluate(async ({ groups, failAfterFirst }) => {
    const fixtureModule = '/src/platform/browser-fixtures.ts';
    const { browserPlatform } = await import(fixtureModule);
    const fixture = { requests: 0 };
    Object.assign(window, { fingerprintFixture: fixture });
    browserPlatform.request = async () => {
      const index = fixture.requests++;
      if (failAfterFirst && index > 0) throw new Error('timeout');
      const text = groups[Math.floor(index / 3)].outputs[index % 3];
      return {
        status: 200, mediaType: 'application/json', bodyText: JSON.stringify({
          model: 'fixture-reported-model', choices: [{ message: { content: text }, finish_reason: 'stop' }],
        }),
      };
    };
  }, { groups: golden.groups, failAfterFirst });
  return () => page.evaluate(() => (window as Window & { fingerprintFixture: { requests: number } }).fingerprintFixture.requests);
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

test('partial transport failure keeps the sample ranking without calibration', async ({ page }) => {
  await page.goto('/');
  const countRequests = await stubFingerprintRequests(page, true);
  await addEndpoint(page);
  await confirmFirstRound(page);
  await expect(page.getByText('部分完成', { exact: true })).toBeVisible();
  await expect(page.getByText('证据不足', { exact: true })).toBeVisible();
  await expect(page.getByText('不可用', { exact: true })).toBeVisible();
  await expect(page.getByText('协议回显：fixture-reported-model', { exact: true })).toBeVisible();
  expect(await countRequests()).toBe(3);
});

test('cancellation leaves settled progress and fits long model identifiers in a narrow view', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await addEndpoint(page, `provider/${'long-model-name'.repeat(12)}`);
  await confirmFirstRound(page);
  await expect(page.getByText('请求中', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: '取消运行' }).click();
  await expect(page.getByRole('heading', { name: '第 1 轮结果' })).toBeVisible();
  await expect(page.getByText('已取消', { exact: true }).first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  await page.screenshot({ path: testInfo.outputPath('fingerprint-narrow.png'), fullPage: true });
});
