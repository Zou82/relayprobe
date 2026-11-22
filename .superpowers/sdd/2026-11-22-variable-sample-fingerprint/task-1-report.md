# Task 1 Report: Pin and Load 50 Challenges

## Implementation

- Added the application-owned challenge extension at `packages/bank/data/fingerprint-challenges-extension.json` with fixed, ordered records `query-37` through `query-50`. The upstream 36-row suite remains unchanged.
- Kept `FINGERPRINT_CHALLENGE_IDS` as the three-ID compatibility/default list and added `FINGERPRINT_DEFAULT_CHALLENGE_COUNT = 3` and `FINGERPRINT_MAX_CHALLENGES = 50`.
- Added `extensionBytes` to `BANK_FILES` and pinned its SHA-256 as `436fc893a46f5bc96c0f9e47ecd6c9dc7bb53fbfc53da89773367a1837586132`.
- Updated the loader and fixtures to read both challenge sources, verify all pinned assets, require exact ordered contiguous IDs, reject malformed counts or empty prompts, and return all 50 records.
- Bound `suiteSha256` to both pinned source hashes using SHA-256 of the UTF-8 string `<suite hash>:<extension hash>`. The resulting value is `2e0123744a72434bcb221102174f11c5390d6a8c5d5494954ade6b0a9a3f2911`.
- Updated `scripts/copy-bank.mjs` to source the extension from `packages/bank/data/`; generated the ignored desktop public copy at `apps/desktop/public/bank/fingerprint-challenges-extension.json`.

## RED/GREEN Evidence

RED command:

```text
npm run test -- packages/bank/test/load.test.ts
```

Before implementation, the new ordered-ID assertion failed as intended: expected `query-01` through `query-50`, received only `query-01` through `query-03`; 1 test failed and 3 passed. This demonstrated the existing loader's three-record limit.

GREEN command:

```text
npm run test -- packages/bank/test/load.test.ts
```

Final result: 1 test file passed, 7 tests passed. Coverage includes successful ordered 50-record loading, unchanged first-three records/default IDs, combined-suite digest, bank/detector/suite/extension tampering, duplicate and missing IDs, and malformed expected counts.

Other verification:

- `npm run typecheck --workspace=@relayprobe/bank` passed.
- `node scripts/copy-bank.mjs --verify` exited 0.
- SHA-256 of the generated desktop extension copy matched the pinned extension hash.
- `git diff --check` passed.
- `npm run typecheck` was also run and currently fails only at `packages/core/src/fingerprint/index.ts:32`, where a downstream caller still supplies the prior three-byte object. This Task 1 change intentionally stays within the bank package and asset-copy script; the repository owner confirmed the core/UI integration and final workspace typecheck are deferred to the remaining tasks.

## Self-Review

- The source suite is not modified; its SHA-256 remains `fb9eabbf1c36048b94ad0507675bbc8f7d34f5b07a450f4d156cf27e4d6d655a`.
- The extension has 14 distinct prompts, IDs 37–50 in order, and positive safe-integer counts.
- Loader validation runs after each source hash is verified and rejects extra, missing, duplicate, or out-of-order rows as well as invalid expected counts and empty prompts.
- The packaged copy is generated under an ignored directory, matching the repository's existing bank-asset packaging convention.
- No Task 1 concern remains; full workspace typecheck depends on the planned downstream `extensionBytes` integration.
