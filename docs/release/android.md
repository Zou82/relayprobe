# Android Release

The Android project is generated under `apps/desktop/src-tauri/gen/android/` by
the pinned Tauri CLI. That directory is local build output and is not committed.

## Build

Install Android Studio command-line tools, Android SDK platform 37, NDK
27.1.12297006, JDK 21, Rust, and the `aarch64-linux-android` and
`x86_64-linux-android` Rust targets. Set `JAVA_HOME`, `ANDROID_HOME`, and
`NDK_HOME`. On Windows, enable Developer Mode or use a build environment
that can create symbolic links for Tauri's compiled Android libraries.
Then run:

```powershell
npm ci
npm run tauri --workspace=@relayprobe/desktop -- android init --ci --skip-targets-install
```

Create the private key directory before generating the upload key:

```powershell
New-Item -ItemType Directory -Force "$env:USERPROFILE\.relayprobe" | Out-Null
```

## Signing

Create a persistent upload key outside the repository and keep a backup in a
private location. Never commit the keystore or `keystore.properties`.

```powershell
keytool -genkeypair -v -keystore "$env:USERPROFILE\.relayprobe\android-release.jks" `
  -storetype JKS -keyalg RSA -keysize 2048 -validity 10000 -alias relayprobe
```

Add `keystore.properties` to `apps/desktop/src-tauri/gen/android/`:

```properties
storeFile=C:/Users/<user>/.relayprobe/android-release.jks
storePassword=<keystore-password>
keyAlias=relayprobe
keyPassword=<key-password>
```

After `android init` and adding `keystore.properties`, run the tracked
post-init configuration. It is safe to run more than once and reads secrets
only from the ignored generated Android project:

```powershell
npm run android:prepare-release
```

## Verify and Package

Build separate ARM64 and x86-64 APKs:

```powershell
npm run tauri --workspace=@relayprobe/desktop -- android build --apk --split-per-abi --target aarch64 x86_64 --ci
```

Verify each release APK before distributing it:

```powershell
apksigner verify --verbose --print-certs <apk-path>
Get-FileHash <apk-path> -Algorithm SHA256
```

The ARM64 APK is suitable for most physical Android devices. The x86-64 APK
is intended for emulators. Keep the signing key stable for future in-place
upgrades of the same Android package.
