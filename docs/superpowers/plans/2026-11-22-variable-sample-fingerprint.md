# Variable-Sample Fingerprint Scoring Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver one reproducible fingerprint ranking from 1–50 fixed challenges, with truthful calibration and stability signals, bounded per-endpoint concurrency, and a shared desktop/Android experience.

**Architecture:** Keep the upstream bank and detector pinned; add an application-owned 14-challenge extension so the validated suite contains 50 unique IDs. `packages/core` will route the unchanged default three-query baseline through the current vendor analyzer and use `rankSharedNumbers` once for all valid outputs in other configurations. The existing React/Tauri application is also the Android UI, so one responsive view and one schema will serve both platforms.

**Tech Stack:** TypeScript, Vitest, React, Vite, Playwright, Tauri 2, pinned `vendor/lm-detector/shared` ranker.

**Spec:** [Variable-sample scoring design](../specs/2026-11-22-fingerprint-scoring-design.md)

## Global Constraints

- Users can select 1–50 challenges; the default remains `query-01`–`query-03`.
- One or more valid answers produce one ranking; invalid answers are excluded, never converted to zero scores.
- Only the exact default three valid answers may use the existing bound closed-set calibration.
- Other query counts and challenge sets show rankings without probability or automatic claim verification.
- Raw scores and score gaps are same-run comparisons, not percentages or accuracy estimates.
- Leave-one-out top-rank retention is descriptive stability, not probability or accuracy.
- The existing 36 upstream challenges, bank, detector, and upstream hashes remain unchanged; add 14 app-owned challenge records and pin their content hash.
- Per-endpoint fingerprint concurrency defaults to 3 and is bounded from 1 to 10.
- Challenge order and request completion order must not change the score.
- Core behavior and result semantics are shared by desktop and Android; Android uses the responsive React/Tauri application.

## File Map

- `packages/bank/data/fingerprint-challenge-extension.json`: application-owned challenges 37–50.
- `packages/bank/src/manifest.ts`: asset hashes, default and maximum challenge counts.
- `packages/bank/src/load.ts`: validate and assemble all 50 challenges.
- `packages/bank/test/{fixtures,load.test}.ts`: pinned and extension asset loading fixtures.
- `scripts/copy-bank.mjs`: verify and package three pinned upstream assets plus the app-owned extension.
- `packages/schema/src/{endpoint,fingerprint}.ts`: optional legacy-compatible endpoint concurrency and fingerprint result fields.
- `packages/core/src/{runner.ts,fingerprint/analyze.ts,fingerprint/challenge.ts,fingerprint/index.ts,fingerprint/verdict.ts}`: bounded dispatch, challenge selection, adaptive scoring and evidence.
- `packages/core/test/{runner.test.ts,fingerprint/analyze.test.ts,fingerprint/verdict.test.ts}`: concurrency and scoring regression coverage.
- `apps/desktop/src/App.tsx`: per-endpoint concurrency control.
- `apps/desktop/src/views/FingerprintView.tsx`: 1–50 count, dynamic preview/progress, same challenge set on retest.
- `apps/desktop/src/components/FingerprintResults.tsx`: ranking-only status, same-run margin, sample totals and stability.
- `apps/desktop/src/views/fingerprint.css`: responsive count and result layout.
- `tests/e2e/fingerprint.spec.ts`: confirmation, selected request count, ranking-only and narrow/mobile layout.
- `docs/superpowers/specs/2026-11-21-relayprobe-product-design.md`: replace the obsolete fixed-three-only product description.

## Task 1: Pin and Load 50 Challenges

**Interfaces:**

```ts
export const FINGERPRINT_DEFAULT_CHALLENGE_COUNT = 3;
export const FINGERPRINT_MAX_CHALLENGES = 50;

type FingerprintAssetBytes = {
  bankBytes: Uint8Array;
  detectorBytes: Uint8Array;
  suiteBytes: Uint8Array;
  extensionBytes: Uint8Array;
};
```

- [ ] Add a loader test proving the suite contains ordered `query-01` through `query-50`, while the default IDs remain `query-01`–`query-03`.
- [ ] Run `npm run test -- packages/bank/test/load.test.ts`; confirm the test fails because the extension asset and 50-row loader are absent.
- [ ] Add 14 distinct fixed prompt records with IDs `query-37`–`query-50`, positive safe-integer expected counts, and nonempty prompts. Keep the original suite file untouched.
- [ ] Add the extension file to `BANK_FILES`; compute its SHA-256 and pin it in `BANK_HASHES`.
- [ ] Validate both source hashes, unique contiguous IDs, prompt text and expected counts before returning the combined challenge list. Compute `suiteSha256` from both pinned source hashes so evidence binds the original suite and extension.
- [ ] Update `readPinnedAssets` and `copy-bank.mjs` to read the extension from `packages/bank/data/`, verify it, and copy it to `apps/desktop/public/bank/`.
- [ ] Add tests for extension-byte tampering, duplicate/missing IDs, malformed expected counts and successful 50-challenge loading.
- [ ] Run `npm run test -- packages/bank/test/load.test.ts`, `node scripts/copy-bank.mjs --verify`, `npm run typecheck`; commit as `feat: load 50 pinned fingerprint challenges`.

## Task 2: Score Any Valid Sample Count

**Interfaces:**

```ts
type FingerprintAnalysis = {
  decision: 'scored' | 'partial' | 'not-model' | 'unscorable';
  ranking: { model: string; displayName: string; family: string; score: number; probability?: number }[];
  diagnostics: { parsedNumbers: number; minimumNumbers: number; accepted: boolean }[];
  sequence?: { modelLike: boolean; autocorrelation: number; smallStepShare: number;
    screening: 'baseline-gate' | 'diagnostic-only' };
  scoreMargin?: number;
  stability?: { topModelRetained: number; recomputations: number };
};

type FingerprintRound = {
  topModel?: string;
  probability?: number;
  probabilityStatus: 'reference-calibrated' | 'unavailable';
  requestedQueries: number;
  usedQueries: number;
  requestResults: RequestResult[];
  analysis: FingerprintAnalysis;
};

function selectFingerprintChallenges(
  assets: LoadedFingerprintAssets, count: number,
): Challenge[];
```

- [ ] Add tests for challenge counts 1, 2, 4, 30 and 50; assert one aggregate ranking for every positive valid count and no ranking when all answers are invalid.
- [ ] Add tests proving partial valid answers still rank, sequence screening is diagnostic-only outside the default three, and the exact default-three golden ranking, score and probabilities remain unchanged.
- [ ] Add tests proving non-baseline counts never expose probabilities or calibrated claim verdicts.
- [ ] Add tests for same-run top-two score margin, leave-one-out top-model retention, no stability for one valid answer, and ranking invariance under reversed answer order.
- [ ] Run `npm run test -- packages/core/test/fingerprint/analyze.test.ts`; confirm the new behavior fails before implementation.
- [ ] Implement `selectFingerprintChallenges` with a strict integer range of 1–50 and stable prefix selection; keep the default prefix unchanged.
- [ ] Route only the exact default three challenge IDs with three accepted answers through `analyzeSharedOutputs`. For other configurations, validate each answer, obtain sequence metrics without applying unvalidated group-size gates, call `rankSharedNumbers` once with all accepted answers, and attach no calibration probability.
- [ ] Compute score margin from the top two same-run raw scores. For two or more accepted answers, recompute the complete ranking once per omitted answer and count whether the original top model remains first.
- [ ] Run `npm run test -- packages/core/test/fingerprint/analyze.test.ts packages/core/test/fingerprint/verdict.test.ts`; commit as `feat: rank variable fingerprint sample groups`.

## Task 3: Configure and Bound Concurrent Requests

**Interfaces:**

```ts
type Endpoint = {
  // Existing fields...
  maxFingerprintConcurrency?: number; // persisted legacy endpoints default to 3
};

type RunInput = {
  // Existing fields...
  concurrency?: number; // omitted callers retain serial behavior
};

type FingerprintRoundInput = RoundInput & {
  challengeCount?: number; // defaults to 3
  challengeIds?: string[]; // supplied on retest to reuse the exact first-round set
};
```

- [ ] Add runner tests with deferred requests that measure maximum active requests, assert the cap is respected, and confirm queued requests do not start after cancellation.
- [ ] Run `npm run test -- packages/core/test/runner.test.ts`; confirm the concurrency behavior is missing.
- [ ] Add a bounded worker pool to `runProbes`; default omitted concurrency to 1 so billing, Pelican, and connection checks retain existing behavior.
- [ ] Validate configured fingerprint concurrency in the inclusive range 1–10; normalize legacy endpoint records without the field to 3.
- [ ] Add a `maxFingerprintConcurrency` integer control (1–10, default 3) to the endpoint editor and persist it through the existing endpoint save path.
- [ ] Add `challengeCount` validation and freeze selected IDs before requests. Retests must reuse the first round's exact IDs. Pass the endpoint cap to the fingerprint runner and record both IDs and concurrency in run parameters.
- [ ] Run runner and fingerprint unit tests plus `npm run typecheck`; commit as `feat: bound fingerprint request concurrency`.

## Task 4: Ship Shared Desktop and Android UI

- [ ] Add a Playwright test selecting one challenge; confirm the request preview says one request, exactly one request is sent, a candidate ranking appears, and the UI states that automatic claim verification is unavailable.
- [ ] Add a Playwright test selecting 30 challenges; confirm the preview and progress counter use 30, the result shows requested/valid counts, and stability is labeled as descriptive.
- [ ] Add a Playwright test that changes the configured concurrency and verifies the endpoint editor persists its value.
- [ ] Run `npm run test:e2e -- tests/e2e/fingerprint.spec.ts`; confirm the new UI scenarios fail before implementation.
- [ ] Replace the hard-coded three-request label with a numeric 1–50 control defaulting to 3. Freeze the count in the confirmation preview.
- [ ] Pass the selected challenge IDs into request progress rendering so it lists the requested challenges in deterministic order and counts actual requests against the selected total.
- [ ] Render rankings for scored and partial runs; show top-two raw-score gap, declared-model position, valid/requested count, and leave-one-out retention only when present.
- [ ] Label calibrated percentages only for the original compatible three-answer baseline. For all other ranked runs show ranking-only/unverified copy and no percent sign.
- [ ] Keep the shared view usable at 360 px and with Android 48 px controls; use the existing `.android` styles and avoid adding explanatory panels.
- [ ] Update product design documentation to describe 1–50 challenges and the calibration boundary.
- [ ] Run the fingerprint Playwright suite at desktop and 360 px mobile emulation, then run `npm run test`, `npm run typecheck`, `npm run build:web`, `npm run verify:core-boundaries`, and `node scripts/copy-bank.mjs --verify`; commit as `feat: present variable-sample fingerprint results`.

## Acceptance Gate

- The default three-query golden ranking, raw score and calibrated probability remain unchanged.
- Any selected count from 1 through 50 can produce one ranking from all valid answers; zero valid answers cannot.
- Only the exact three-query baseline can expose the existing bound probabilities or claim verdict.
- Request scheduling respects the endpoint's 1–10 concurrency cap and cannot alter challenge order or scores.
- The challenge assets identify the exact 50-query suite by a reproducible hash; upstream bank and detector bytes remain pinned.
- Desktop and Android share the same result schema and 1–50 workflow; the narrow viewport has no horizontal overflow.
