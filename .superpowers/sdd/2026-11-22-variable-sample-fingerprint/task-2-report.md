# Task 2 Report: Score Any Valid Sample Count

## RED

Before implementation, the focused analyzer suite failed 24 of 26 tests. The existing code had no challenge selector, treated every analysis as a three-answer flow, did not expose score margin or leave-one-out stability, and routed non-default groups through the calibrated three-answer analyzer. The run also exposed the missing extension-byte plumbing: `runFingerprintRound` failed while loading `fingerprint-challenges-extension.json`.

## GREEN

Implemented variable-size fingerprint analysis:

- Added strict 1–50 stable-prefix challenge selection.
- Added optional ordered `challengeIds` validation for known, unique IDs.
- Added `extension` to shared `FingerprintAssets` and passed it through core asset loading.
- Preserved the exact query-01/query-02/query-03 accepted-answer baseline path and golden ranking/probabilities.
- Routed all other sets through validation plus one aggregate `rankSharedNumbers` call; valid partial subsets rank, all-invalid sets remain unscorable, and no non-baseline probability/calibrated verdict is exposed.
- Added diagnostic-only sequence metrics outside baseline gating.
- Added same-run top-two score margin and leave-one-out retention for two or more valid answers.
- Preserved ranking under reversed accepted-answer order.

## Verification

`npm run test -- packages/core/test/fingerprint/analyze.test.ts packages/core/test/fingerprint/verdict.test.ts`

- 2 test files passed
- 30 tests passed

`npm run typecheck --workspace=@relayprobe/core --workspace=@relayprobe/schema`

- Passed

## Scope Note

The desktop asset loader remains unchanged for Task 4 and will need to fetch the new extension asset before the desktop package typechecks. The untracked `.playwright-cli/` directory was left untouched.

## Review Fix

Added a regression test proving that explicitly ordered query-03/query-01/query-02 answers still use the default-three baseline when the text order matches the challenge ID order. Baseline detection now compares the unique selected IDs against the canonical three-ID set while retaining the supplied text/challenge alignment.

RED: the new test returned `diagnostic-only` instead of `baseline-gate`.

GREEN: `npm run test -- packages/core/test/fingerprint/analyze.test.ts packages/core/test/fingerprint/verdict.test.ts` passed (2 files, 32 tests).
