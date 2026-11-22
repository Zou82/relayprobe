import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BANK_FILES, BANK_HASHES } from '../packages/bank/src/manifest.ts';

const root = fileURLToPath(new URL('../', import.meta.url));

export async function copyFingerprintBank({ verifyOnly = false } = {}) {
  const files = await Promise.all(Object.entries(BANK_HASHES).map(async ([name, hash]) => {
    const dataDirectory = name === BANK_FILES.extensionBytes
      ? join(root, 'packages', 'bank', 'data')
      : join(root, 'vendor', 'lm-detector', 'data');
    const bytes = await readFile(join(dataDirectory, name));
    if (createHash('sha256').update(bytes).digest('hex') !== hash) throw new Error(`Fingerprint asset SHA-256 mismatch: ${name}`);
    return [name, bytes];
  }));
  if (verifyOnly) return;

  let directory = await realpath(root);
  for (const part of ['apps', 'desktop', 'public', 'bank']) {
    directory = join(directory, part);
    await mkdir(directory).catch(error => { if (error.code !== 'EEXIST') throw error; });
    if (!(await lstat(directory)).isDirectory() || await realpath(directory) !== directory) {
      throw new Error('Invalid fingerprint asset destination');
    }
  }
  await Promise.all(files.map(async ([name, bytes]) => {
    const path = join(directory, name);
    const current = await lstat(path).catch(error => { if (error.code !== 'ENOENT') throw error; });
    if (current && (!current.isFile() || current.nlink !== 1)) throw new Error(`Invalid fingerprint asset destination: ${name}`);
    if (current && (await readFile(path)).equals(bytes)) return;
    await writeFile(path, bytes);
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await copyFingerprintBank({ verifyOnly: process.argv.includes('--verify') });
}
