import { expect, test } from '@playwright/test';
import { mountPelican } from './fixtures/mount-pelican';

const svg = '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>';

test('requests the unchanged prompt only after confirmation, then exposes SVG source and a text download', async ({ page }) => {
  await mountPelican(page, `\`\`\`svg\n${svg}\n\`\`\``);
  await page.getByRole('button', { name: '生成' }).click();
  const dialog = page.getByRole('dialog', { name: '确认请求' });
  await expect(dialog.getByText('pelican-v1', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => Reflect.get(window, 'pelicanFixture').requests.length)).toBe(0);
  await dialog.getByRole('button', { name: '确认发送' }).click();
  await expect(page.getByText('已提取 SVG', { exact: true })).toBeVisible();
  await expect(page.getByText('未提供用量')).toBeVisible();
  const result = page.getByRole('article', { name: 'primary' });
  await expect(result.getByTitle('SVG 安全预览').contentFrame().locator('circle')).toBeVisible();
  await result.getByRole('button', { name: 'SVG 源码' }).click();
  await expect(result.locator('pre')).toHaveText(svg);
  await result.getByRole('button', { name: '下载源码' }).click();
  expect(await page.evaluate(() => Reflect.get(window, 'pelicanFixture').exports)).toEqual([
    { name: 'pelican.svg.txt', contents: svg },
  ]);
  const evidence = await page.evaluate(async () => {
    const fixture = Reflect.get(window, 'pelicanFixture');
    return { body: fixture.requests[0].body, run: (await fixture.runs())[0] };
  });
  expect(evidence.body).toEqual({
    model: 'fixture-model', stream: false, max_completion_tokens: 4096,
    messages: [{ role: 'user', content: 'Generate an SVG of a pelican riding a bicycle' }],
  });
  expect(evidence.run.parameters.promptSha256).toBe('b60df10b578f3008ff256ad7120b43e295aa9f43ca3daa9031aacd8aa706db6d');
  expect(evidence.run.requests[0].completion.text).toBe('');
});

test('keeps the first endpoint evidence when a reference request returns an API error', async ({ page }) => {
  await mountPelican(page, 'Plain fixture text');
  await page.getByLabel('参考端点').selectOption('error');
  await page.getByRole('button', { name: '生成' }).click();
  await page.getByRole('button', { name: '确认发送' }).click();
  const primary = page.getByRole('article', { name: 'primary' });
  const reference = page.getByRole('article', { name: 'error' });
  await expect(primary.getByText('未发现 SVG')).toBeVisible();
  await expect(primary.locator('pre')).toHaveText('Plain fixture text');
  await expect(reference.getByText('API 请求出错')).toBeVisible();
  const bodies = await page.evaluate(() => Reflect.get(window, 'pelicanFixture').requests.map((request: { body: unknown }) => request.body));
  expect(bodies).toHaveLength(2);
  expect(bodies[0]).toEqual(bodies[1]);
});

test('keeps completed evidence after cancellation and contains a long source at 360px', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const longSvg = `<svg><desc>${'x'.repeat(9000)}</desc></svg>`;
  await mountPelican(page, longSvg);
  await page.getByLabel('参考端点').selectOption('slow');
  await page.getByRole('button', { name: '生成' }).click();
  await page.getByRole('button', { name: '确认发送' }).click();
  const reference = page.getByRole('article', { name: 'slow' });
  await expect(reference.getByText('请求中', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '取消运行' }).click();
  await expect(reference.getByText('已取消', { exact: true })).toBeVisible();
  const primary = page.getByRole('article', { name: 'primary' });
  await primary.getByRole('button', { name: 'SVG 源码' }).click();
  await expect(primary.locator('pre')).toHaveText(longSvg);
  expect(await primary.locator('pre').evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});
