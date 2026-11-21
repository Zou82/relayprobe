import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import { PELICAN_PROMPT, PELICAN_PROMPT_SHA256, PELICAN_PROMPT_VERSION } from '../../src/pelican/prompt.v1';

test('the v1 run records the hash of the exact classic UTF-8 prompt', () => {
  expect(PELICAN_PROMPT_VERSION).toBe('pelican-v1');
  expect(PELICAN_PROMPT).toBe('Generate an SVG of a pelican riding a bicycle');
  const digest = createHash('sha256').update(PELICAN_PROMPT, 'utf8').digest('hex');
  expect(digest).toBe('b60df10b578f3008ff256ad7120b43e295aa9f43ca3daa9031aacd8aa706db6d');
  expect(PELICAN_PROMPT_SHA256).toBe(digest);
});
