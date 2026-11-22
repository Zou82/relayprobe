import { expect, test } from '@playwright/test';

for (const width of [320, 360]) {
  test(`phone navigation remains usable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');

    const navigation = page.getByRole('navigation', { name: '主导航' });
    await expect(navigation.getByRole('button')).toHaveCount(6);
    await expect(navigation.getByRole('button').first()).toBeVisible();

    const touchHeight = await navigation.getByRole('button').first().evaluate(element =>
      Math.round(element.getBoundingClientRect().height),
    );
    expect(touchHeight).toBeGreaterThanOrEqual(48);

    const pageWidth = await page.evaluate(() => ({
      body: document.body.scrollWidth,
      viewport: window.innerWidth,
    }));
    expect(pageWidth.body).toBeLessThanOrEqual(pageWidth.viewport);

    for (const label of ['模型指纹', '鹈鹕对照', '计费核验', '报告', '设置']) {
      await navigation.getByRole('button', { name: label }).click();
      await expect(page.locator('h1')).toBeVisible();
    }
  });
}
