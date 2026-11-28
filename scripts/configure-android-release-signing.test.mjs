import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { configureAndroidReleaseSigning } from './configure-android-release-signing.mjs';

const generatedGradle = `import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
}

android {
    namespace = "com.relayprobe.desktop"
    defaultConfig {
        applicationId = "com.relayprobe.desktop"
    }
    buildTypes {
        getByName("release") {
            isMinifyEnabled = false
        }
    }
}
`;

async function withGeneratedProject(gradle, run) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'relayprobe-android-signing-'));
  const appDirectory = path.join(
    root,
    'apps',
    'desktop',
    'src-tauri',
    'gen',
    'android',
    'app',
  );
  await mkdir(appDirectory, { recursive: true });
  const gradlePath = path.join(appDirectory, 'build.gradle.kts');
  await writeFile(gradlePath, gradle);
  try {
    await run({ root, gradlePath });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test('adds release signing support to a clean generated Gradle project', async () => {
  await withGeneratedProject(generatedGradle, async ({ root, gradlePath }) => {
    assert.equal(await configureAndroidReleaseSigning(root), 'configured');

    const result = await readFile(gradlePath, 'utf8');
    assert.match(result, /rootProject\.file\("keystore\.properties"\)/);
    assert.match(result, /keyAlias = relayprobeSigningProperties\.getProperty\("keyAlias"\)/);
    assert.match(result, /keyPassword = relayprobeSigningProperties\.getProperty\("keyPassword"\)/);
    assert.match(result, /storeFile = file\(relayprobeSigningProperties\.getProperty\("storeFile"\)\)/);
    assert.match(result, /storePassword = relayprobeSigningProperties\.getProperty\("storePassword"\)/);
    assert.match(result, /signingConfig = signingConfigs\.getByName\("relayprobeRelease"\)/);
  });
});

test('is idempotent when run more than once', async () => {
  await withGeneratedProject(generatedGradle, async ({ root, gradlePath }) => {
    await configureAndroidReleaseSigning(root);
    const first = await readFile(gradlePath, 'utf8');

    assert.equal(await configureAndroidReleaseSigning(root), 'unchanged');
    assert.equal(await readFile(gradlePath, 'utf8'), first);
  });
});

test('preserves a complete signing setup already present in the generated project', async () => {
  const existingSigning = generatedGradle.replace(
    'android {\n',
    `val signingPropertiesFile = rootProject.file("keystore.properties")
val signingProperties = Properties().apply {
    if (signingPropertiesFile.exists()) {
        signingPropertiesFile.inputStream().use { load(it) }
    }
}

android {
    signingConfigs {
        if (signingPropertiesFile.exists()) {
            create("release") {
                keyAlias = signingProperties.getProperty("keyAlias")
                keyPassword = signingProperties.getProperty("keyPassword")
                storeFile = file(signingProperties.getProperty("storeFile"))
                storePassword = signingProperties.getProperty("storePassword")
            }
        }
    }
    buildTypes {
        getByName("release") {
            if (signingPropertiesFile.exists()) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }
`,
  );
  await withGeneratedProject(existingSigning, async ({ root, gradlePath }) => {
    assert.equal(await configureAndroidReleaseSigning(root), 'unchanged');
    assert.equal(await readFile(gradlePath, 'utf8'), existingSigning);
  });
});

test('rejects an unsupported Gradle template without changing it', async () => {
  const unsupported = 'plugins { id("com.android.application") }\n';
  await withGeneratedProject(unsupported, async ({ root, gradlePath }) => {
    await assert.rejects(configureAndroidReleaseSigning(root), /could not find exactly one android block/);
    assert.equal(await readFile(gradlePath, 'utf8'), unsupported);
  });
});
