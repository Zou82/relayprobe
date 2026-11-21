import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';

export async function mountPelican(page: Page, text: string, previewOnly = false) {
  await page.goto('/');
  const path = fileURLToPath(new URL('./pelican.tsx', import.meta.url)).replaceAll('\\', '/');
  await page.evaluate(async ({ path, text, previewOnly }) => {
    const fixture = await import(`/@fs/${path}`);
    await fixture.mountPelican(text, previewOnly);
  }, { path, text, previewOnly });
}
