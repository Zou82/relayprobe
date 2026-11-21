import { expect, test } from '@playwright/test';
import { mountPelican } from './fixtures/mount-pelican';

test('previews a safe node tree inside a sandbox with an opaque origin and a restrictive CSP', async ({ page }) => {
  await mountPelican(page, '<svg viewBox="0 0 10 10"><title>Fixture drawing</title><circle cx="5" cy="5" r="4"/></svg>', true);
  const iframe = page.getByTitle('SVG 安全预览');
  await expect(iframe).toHaveAttribute('sandbox', '');
  await expect(iframe).toHaveAttribute('srcdoc', /default-src 'none'.*img-src 'none'.*style-src 'none'.*connect-src 'none'/);
  const circle = iframe.contentFrame().locator('circle');
  await expect(circle).toBeVisible();
  await expect(page.locator('body > svg')).toHaveCount(0);
  expect(await circle.evaluate(() => {
    try { return { origin: self.origin, parent: parent.document.title }; }
    catch { return { origin: self.origin, parent: null }; }
  })).toEqual({ origin: 'null', parent: null });
});

test('unsupported SVG never creates a preview, executes a script, or loads a resource', async ({ page }) => {
  let requests = 0;
  await page.route('https://pelican.invalid/**', async route => { requests++; await route.abort(); });
  const fixtures = [
    '<svg><script>window.previewSentinel = 1</script></svg>',
    '<svg onload="window.previewSentinel = 1"/>',
    '<svg><circle onerror="window.previewSentinel = 1"/></svg>',
    '<svg><foreignObject/></svg>',
    '<svg><a href="javascript:void(0)"/></svg>',
    '<svg><image href="https://pelican.invalid/fixture.png"/></svg>',
    '<svg><path fill="url(https://pelican.invalid/paint)"/></svg>',
    '<svg><style>@import "https://pelican.invalid/fixture.css";</style></svg>',
    '<?xml-stylesheet href="https://pelican.invalid/fixture.css"?><svg/>',
    '<!DOCTYPE svg [<!ENTITY label "Fixture">]><svg><title>&label;</title></svg>',
    '<svg><svg><circle/></svg></svg>',
  ];
  for (const source of fixtures) {
    await mountPelican(page, source, true);
    await expect(page.getByText('预览不可用', { exact: true })).toBeVisible();
    await expect(page.getByTitle('SVG 安全预览')).toHaveCount(0);
    expect(await page.evaluate(() => 'previewSentinel' in window)).toBe(false);
  }
  expect(requests).toBe(0);
});
