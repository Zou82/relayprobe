import { expect, test } from '@playwright/test';

const destinations = [
  { label: '工作台', heading: '工作台' },
  { label: '模型指纹', heading: '模型指纹' },
  { label: '鹈鹕对照', heading: '鹈鹕对照' },
  { label: '计费核验', heading: '计费核验' },
  { label: '报告', heading: '报告' },
  { label: '设置', heading: '设置' },
];

async function addEndpoint(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: '添加端点' }).click();
  await page.getByLabel('名称').fill('mobile-fixture');
  await page.getByLabel('Base URL').fill('https://fixture.example/v1');
  await page.getByLabel('标称模型').fill('fixture-model');
  await page.getByLabel('API Key').fill('fixture-key');
  await page.getByRole('button', { name: '保存端点' }).click();
  await expect(page.getByText('mobile-fixture', { exact: true })).toBeVisible();
}

async function expectNoHorizontalOverflow(page: import('@playwright/test').Page) {
  const dimensions = await page.evaluate(() => ({
    body: document.body.scrollWidth,
    document: document.documentElement.scrollWidth,
    viewport: window.innerWidth,
  }));
  expect(dimensions.body).toBeLessThanOrEqual(dimensions.viewport);
  expect(dimensions.document).toBeLessThanOrEqual(dimensions.viewport);
}

async function expectTouchTargets(page: import('@playwright/test').Page) {
  const shortTargets = await page.locator(
    '.nav-item, .button, .icon-button, .field input:not([type="checkbox"]):not([type="radio"]), .field select, .check-control, .switch-control',
  ).filter({ visible: true }).evaluateAll(elements => elements
    .map(element => ({ name: element.getAttribute('aria-label') ?? element.textContent?.trim(), height: Math.round(element.getBoundingClientRect().height) }))
    .filter(target => target.height < 48));
  expect(shortTargets).toEqual([]);
}

for (const width of [320, 360]) {
  test(`phone navigation remains usable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    await addEndpoint(page);

    const navigation = page.getByRole('navigation', { name: '主导航' });
    await expect(navigation.getByRole('button')).toHaveCount(6);
    await expectNoHorizontalOverflow(page);
    await expectTouchTargets(page);

    for (const destination of destinations) {
      await navigation.getByRole('button', { name: destination.label, exact: true }).click();
      await expect(page.getByRole('heading', { level: 1, name: destination.heading, exact: true })).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await expectTouchTargets(page);
    }

    await navigation.getByRole('button', { name: '鹈鹕对照', exact: true }).click();
    await page.getByRole('button', { name: '生成', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: '确认发送' }).click();
    const resultControls = page.locator('.pelican-result-controls');
    await expect(resultControls).toBeVisible();
    const shortResultControls = await resultControls.locator('button').evaluateAll(elements =>
      elements.map(element => element.getBoundingClientRect().height).filter(height => height < 48),
    );
    expect(shortResultControls).toEqual([]);
    await expectNoHorizontalOverflow(page);
  });
}

test('keeps fingerprint and Pelican views available without Array.prototype.at', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.addInitScript(() => {
    Object.defineProperty(Array.prototype, 'at', { configurable: true, value: undefined });
  });
  await page.goto('/');
  const navigation = page.getByRole('navigation', { name: '主导航' });

  await navigation.getByRole('button', { name: '模型指纹', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: '模型指纹', exact: true })).toBeVisible();
  await navigation.getByRole('button', { name: '鹈鹕对照', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: '鹈鹕对照', exact: true })).toBeVisible();
  expect(pageErrors).toEqual([]);
});
