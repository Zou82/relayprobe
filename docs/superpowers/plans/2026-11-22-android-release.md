# Android Release Implementation Plan

> **For agentic workers:** Execute this plan inline in the current authorized `main` checkout. Keep unrelated ignored data intact and use a fresh verification run before pushing or publishing.

**Goal:** Finish and validate the Android RelayProbe app, then publish the source and a signed APK to GitHub Release.

**Architecture:** Reuse the existing React/Tauri app and shared domain packages. Keep Windows Credential Manager unchanged; initialize an Android KeyStore-backed credential store before the app accepts commands, write Android save-dialog URIs through Tauri's filesystem plugin, and adapt touch sizing at phone breakpoints.

**Tech Stack:** React, TypeScript, Vite, Tauri 2, Rust, `android-native-keyring-store`, `tauri-plugin-dialog`, `tauri-plugin-fs`, Playwright, Gradle, ADB, `keytool`, `apksigner`.

**Spec:** [Android release design](../specs/2026-11-22-android-release-design.md)

## Global Constraints

- Reuse the shared React UI, schemas, and domain logic for desktop and Android.
- Android credentials use Android Keystore-backed storage; never silently fall back to plaintext.
- Keep the Windows keyring implementation and Windows credentials unchanged.
- Use the native Android save picker and support its `content://` document URI.
- Keep signing keystores, passwords, and generated Android signing config outside tracked source.
- Preserve user-owned `.playwright-cli/` and ignored Android generation/build data.
- Do not interact with the MI 6 while a user application is in the foreground.

---

### Task 1: Android Credential Store

**Files:**
- Modify: `apps/desktop/src-tauri/Cargo.toml`
- Modify: `apps/desktop/src-tauri/src/vault.rs`
- Modify: `apps/desktop/src-tauri/src/lib.rs`

**Interfaces:**
- Consumes: existing `vault::{read, write, remove}` contract and Windows keyring backend.
- Produces: Android implementations of the same contract backed by `android-native-keyring-store` and initialized before Tauri commands are usable.

- [ ] Add platform-specific Android store dependencies while leaving the Windows `keyring` dependency and service/account identifiers unchanged.
- [ ] Add an Android credential round-trip test path that exercises the real UI save and subsequent request on an installed Android build; do not add a plaintext or memory fallback.
- [ ] Initialize the Android store during Tauri setup and map missing credentials to the existing `credential_missing` behavior.
- [ ] Run host Rust tests and build the Android target to validate target-specific dependencies and JNI linking.

### Task 2: Android Document Export

**Files:**
- Modify: `apps/desktop/src-tauri/Cargo.toml`
- Modify: `apps/desktop/src-tauri/src/lib.rs`
- Modify: `apps/desktop/src-tauri/capabilities/default.json` only if the plugin requires an explicit capability.
- Test: focused Rust tests for export validation and device QA for a saved and cancelled document picker.

**Interfaces:**
- Consumes: existing `export_file(name, contents)` command and `tauri-plugin-dialog`.
- Produces: successful writes to both desktop filesystem paths and Android document-provider URIs.

- [ ] Characterize Android dialog return values and the filesystem plugin `open` API from the pinned local crate sources.
- [ ] Add `tauri-plugin-fs`, initialize it, and add a test for accepted filename/size bounds and rejected paths/extensions.
- [ ] Keep existing secret redaction before save and open the selected `FilePath` with write/create/truncate options through `app.fs().open`.
- [ ] Verify Android save and cancel flows on an installed build and preserve desktop export E2E behavior.

### Task 3: Phone Touch and Layout

**Files:**
- Modify: `apps/desktop/src/styles.css`
- Modify: feature styles only where the shared phone breakpoint still clips content.
- Test: `tests/e2e/mobile.spec.ts`

**Interfaces:**
- Consumes: the existing shared `App` and all six feature views.
- Produces: usable touch controls, navigation, and evidence layouts at 320 px and 360 px viewport widths.

- [ ] Add mobile E2E assertions for page width, six navigation destinations, and minimum heights for primary controls.
- [ ] Run the new E2E test before CSS changes and confirm the touch-size/overflow assertions fail.
- [ ] Add responsive touch sizing and adjust only the layouts shown to overflow in the test.
- [ ] Run the new test at both viewport sizes and keep the existing reduced-motion rule.

### Task 4: Android Build and Device QA

**Files:**
- Modify: `docs/release/android.md`
- Add or modify only tracked Android configuration needed to reproduce a release build.
- Artifact: signed `.apk` under `dist/android/` (ignored build output or release asset; never commit it as source).

- [ ] Inspect the ignored generated Android project and signing state without deleting or replacing existing user data.
- [ ] Configure a persistent release signing key outside the repository and verify that no secret or key file is staged.
- [ ] Build the release APK with the locked frontend/Rust dependencies and verify APK signature, ABI and package ID.
- [ ] Install and launch on the Android emulator; inspect UI tree and crash logs, and exercise feature navigation, local persistence, and file export.
- [ ] Re-check the MI 6 foreground app before every interaction; install and exercise the same critical flows only while it is idle.
- [ ] Run the full JavaScript, Rust, browser E2E, core-boundary, fingerprint-bank, and Android build verification set.

### Task 5: GitHub Release

**Files:**
- Source commits on `main`.
- GitHub Release with the signed APK asset and SHA-256 checksum.

- [ ] Confirm remote `main` has not advanced incompatibly and push the verified local commits without force.
- [ ] Create a versioned GitHub Release and upload the APK plus checksum using available authenticated GitHub tooling.
- [ ] Read the release metadata back from GitHub and verify the downloadable asset name and size.
- [ ] Shut down the MI 6 only after APK release verification and after re-checking that the device is idle.

## Acceptance Gate

- Android API keys round-trip through native encrypted storage across process restart, with no plaintext fallback.
- All current feature workflows remain available in the shared Android UI and fit narrow phone viewports.
- Android system file export saves through a content URI and treats picker cancellation as a non-error.
- Desktop Rust, TypeScript, and Playwright suites pass, and the release Android build installs and launches.
- GitHub Release contains the signed APK and a verified SHA-256 checksum; only then may the idle MI 6 be powered off.
