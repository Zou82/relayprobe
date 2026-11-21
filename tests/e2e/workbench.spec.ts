import { expect, test } from '@playwright/test';

test('saves a fixture endpoint and dispatches only after confirmation', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '添加端点' }).click();
  await page.getByLabel('名称').fill('Fixture Alpha');
  await page.getByLabel('Base URL').fill('https://fixture.example/v1');
  await page.getByRole('radio', { name: 'Responses' }).check();
  await page.getByRole('radio', { name: 'Messages' }).check();
  await page.getByRole('radio', { name: 'Chat Completions' }).check();
  await page.getByLabel('标称模型').fill('fixture-model');
  await page.getByLabel('API Key').fill('fixture-key');
  await page.getByRole('button', { name: '保存端点' }).click();
  await expect(page.getByText('Fixture Alpha', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '模拟连接' }).click();
  const confirmation = page.getByRole('dialog', { name: '确认请求' });
  await expect(confirmation.getByText('fixture.example')).toBeVisible();
  await confirmation.getByRole('button', { name: '返回' }).click();
  await page.getByRole('button', { name: '报告' }).click();
  await expect(page.getByText('暂无运行记录')).toBeVisible();
  await page.getByRole('button', { name: '工作台' }).click();
  await page.getByRole('button', { name: '模拟连接' }).click();
  await confirmation.getByRole('button', { name: '确认发送' }).click();
  await expect(page.getByText('已完成', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '报告' }).click();
  await expect(page.getByText('Fixture Alpha', { exact: true })).toBeVisible();
});

test('fits a 360px workbench with motion disabled', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '工作台' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

test('requires explicit confirmation in the app before deleting an endpoint', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '添加端点' }).click();
  await page.getByLabel('名称').fill('Delete fixture');
  await page.getByLabel('Base URL').fill('https://fixture.example/v1');
  await page.getByLabel('标称模型').fill('fixture-model');
  await page.getByLabel('API Key').fill('fixture-key');
  await page.getByRole('button', { name: '保存端点' }).click();
  const row = page.locator('.endpoint-row').filter({ hasText: 'Delete fixture' });
  await row.getByRole('button', { name: '删除端点' }).click();
  const dialog = page.getByRole('dialog', { name: '删除端点' });
  await dialog.getByRole('button', { name: '取消' }).click();
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: '删除端点' }).click();
  await dialog.getByRole('button', { name: '确认删除' }).click();
  await expect(row).toHaveCount(0);
});
