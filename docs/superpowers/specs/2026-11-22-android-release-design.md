# Android Release Design

## Goal

Ship the existing RelayProbe application as an Android companion with the
same endpoint, fingerprint, Pelican, billing, history, and report workflows
as desktop, adapted for phone-sized touch screens.

## Architecture

Keep React, TypeScript schemas, and `packages/core` shared. Android-specific
secrets use the native Android KeyStore-backed credential store; Windows
continues using its existing Windows Credential Manager backend. File export
uses Tauri's native save dialog and filesystem bridge so Android document URIs
are written through the Storage Access Framework rather than treated as local
paths.

## Security

- API keys are never persisted in Android app files or browser storage.
- Android credential-store initialization failure blocks credential operations
  instead of falling back to plaintext.
- The Windows credential backend and existing Windows data remain unchanged.
- APK signing keys and passwords stay outside the repository and generated
  signing files remain ignored.

## Mobile UX

- Preserve all six existing navigation destinations and all shared workflows.
- At phone breakpoints, interactive controls meet a 48 CSS-pixel minimum touch
  target where the layout permits; dense result evidence remains scrollable.
- No horizontal page overflow at 320 px and 360 px CSS viewport widths.
- Existing reduced-motion behavior remains in effect.

## Verification and Release

- Run the complete TypeScript tests, type checks, Playwright E2E tests,
  Rust tests, core-boundary checks, bank verification, and Android release
  build.
- Install and launch the current APK on the emulator and the attached MI 6
  when that device is not being actively used.
- Exercise credential persistence, the native save picker, all feature
  navigation, and report/history on Android.
- Publish source and a signed, installable APK to a GitHub Release only after
  the verification gates pass.
