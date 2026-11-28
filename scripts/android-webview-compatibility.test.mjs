import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { loadConfigFromFile, resolveConfig } from 'vite';

test('targets the Android 8 system WebView JavaScript and CSS baseline', async () => {
  const previousTarget = process.env.TAURI_ENV_TARGET_TRIPLE;
  process.env.TAURI_ENV_TARGET_TRIPLE = 'aarch64-linux-android';
  try {
    const loaded = await loadConfigFromFile(
      { command: 'build', mode: 'production' },
      path.resolve('apps/desktop/vite.config.ts'),
    );
    const resolved = await resolveConfig(loaded.config, 'build', 'production');

    assert.deepEqual(resolved.build.target, ['chrome69']);
    assert.equal(loaded.config.build.cssTarget, 'chrome69');
    assert.ok(resolved.plugins.some(plugin => plugin.name === 'vite:legacy-config'));
  } finally {
    if (previousTarget === undefined) delete process.env.TAURI_ENV_TARGET_TRIPLE;
    else process.env.TAURI_ENV_TARGET_TRIPLE = previousTarget;
  }
});

test('leaves non-Android builds on the default Vite target', async () => {
  const previousTarget = process.env.TAURI_ENV_TARGET_TRIPLE;
  delete process.env.TAURI_ENV_TARGET_TRIPLE;
  try {
    const loaded = await loadConfigFromFile(
      { command: 'build', mode: 'production' },
      path.resolve('apps/desktop/vite.config.ts'),
    );
    const resolved = await resolveConfig(loaded.config, 'build', 'production');

    assert.equal(loaded.config.build.target, undefined);
    assert.equal(loaded.config.build.cssTarget, undefined);
    assert.ok(!resolved.plugins.some(plugin => plugin.name === 'vite:legacy-config'));
  } finally {
    if (previousTarget === undefined) delete process.env.TAURI_ENV_TARGET_TRIPLE;
    else process.env.TAURI_ENV_TARGET_TRIPLE = previousTarget;
  }
});
