# Task 3 Report: Configure and Bound Concurrent Requests

## Implementation

- Added optional `Endpoint.maxFingerprintConcurrency` and `RunInput.concurrency`. Omitted run concurrency remains serial (`1`) for billing, Pelican, connection, and other existing callers.
- Replaced the serial loop in `runProbes` with a bounded worker pool. Each result is written to its original probe index, keeping `RunRecord.requests` and downstream fingerprint evidence in challenge order even when responses settle out of order. Workers stop dequeuing as soon as the signal is aborted.
- Added deferred-request runner tests measuring maximum active requests and proving cancellation prevents queued work from starting.
- Added endpoint concurrency defaulting and inclusive integer validation (`1`–`10`) in the memory platform. Added a `1`–`10` endpoint editor number control with default `3`.
- Added native serde defaults so legacy stored endpoint JSON and omitted draft fields normalize to `3`; native draft validation rejects values outside the configured range. The save/list path round-trips the configured value through SQLite.
- Passed the configured endpoint cap into fingerprint runs and recorded challenge count, selected challenge IDs, and concurrency in run parameters. The desktop asset loader now includes the extension asset; retests pass the first round's exact IDs and count.

## RED/GREEN Evidence

Runner RED:

```text
npm run test -- packages/core/test/runner.test.ts
```

Before the worker pool, both deferred-request tests failed because only `first` started instead of the expected two active requests. The failure demonstrated the existing serial dispatcher did not honor a concurrency cap.

Endpoint persistence RED:

```text
npm run test -- packages/platform/test/memory.test.ts
```

Before memory-platform normalization, 4 of 5 tests failed: omitted concurrency remained `undefined`, and values `0`, `11`, and `1.5` were accepted.

## Verification

```text
npm run test -- packages/core/test/runner.test.ts packages/core/test/fingerprint packages/platform/test
```

- 4 test files passed
- 41 tests passed

```text
npm run typecheck
```

- All workspace typechecks passed.

```text
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml store::tests
```

- 4 native tests passed, covering legacy JSON defaulting, draft defaults and boundaries, invalid values, and SQLite round-trip persistence.

`git diff --check` passed. `cargo fmt --check` is not clean on this checkout and reports formatting differences across existing Rust modules and pre-existing sections of `store.rs`; no broad formatting churn was applied.

## Self-Review

- Default callers remain serial; fingerprint runs use only the endpoint's validated cap.
- Completion order affects event arrival order only, not request-record or fingerprint-evidence assembly order.
- Cancellation can leave already-started requests settling, but no queued request is dispatched afterward.
- The untracked `.playwright-cli/` directory was left untouched.
