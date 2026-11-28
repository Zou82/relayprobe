import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

test('declares the Tauri mobile entry point that generates Android JNI bindings', async () => {
  const sourcePath = path.join(
    process.cwd(),
    'apps',
    'desktop',
    'src-tauri',
    'src',
    'lib.rs',
  );
  const source = await readFile(sourcePath, 'utf8');

  assert.match(
    source,
    /#\[cfg_attr\(mobile,\s*tauri::mobile_entry_point\)\]\s*pub fn run\(\)/,
  );
});
