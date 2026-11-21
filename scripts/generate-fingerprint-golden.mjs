import { createReadStream } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { loadFingerprintAssets } from '../packages/bank/src/load.ts';
import { analyzeSharedOutputs } from '../vendor/lm-detector/shared/shared-detector.ts';

const base = new URL('../vendor/lm-detector/data/', import.meta.url);
const [bankBytes, detectorBytes, suiteBytes] = await Promise.all([
  'unified_bank.json', 'shared_detector.bin', 'enrollment-suite.json',
].map(name => readFile(new URL(name, base))));
const { bank, detector, challenges, manifest } = await loadFingerprintAssets({ bankBytes, detectorBytes, suiteBytes });
const groups = [];
const reference = createInterface({ input: createReadStream(new URL('unified_reference.jsonl', base)), crlfDelay: Infinity });
for await (const line of reference) {
  if (!line) continue;
  const row = JSON.parse(line);
  const outputs = challenges.map(challenge => row.samples.find(sample => sample.challenge_id === challenge.id)?.text);
  if (outputs.some(text => !text)) continue;
  const result = analyzeSharedOutputs(challenges.map((challenge, index) => ({
    text: outputs[index], expected_count: challenge.expected_count,
  })), bank, detector);
  if (groups.length && (!result.prediction || result.prediction === groups[0].top5[0]?.model)) continue;
  groups.push({
    referenceId: row.id, outputs,
    probabilityStatus: result.probability_status === 'reference_calibrated' ? 'reference-calibrated' : 'unavailable',
    top5: result.results.slice(0, 5).map(({ model, score, probability }) => ({ model, score, probability })),
  });
  if (groups.length === 2) break;
}
if (groups.length !== 2 || groups.some(group => group.top5.length !== 5)) throw new Error('Missing scored reference groups');
const golden = { commit: manifest.commit, builtAt: manifest.builtAt, groups };
const output = new URL('../packages/core/test/fixtures/fingerprint/', import.meta.url);
await mkdir(output, { recursive: true });
await writeFile(new URL('golden.json', output), `${JSON.stringify(golden, null, 2)}\n`);
