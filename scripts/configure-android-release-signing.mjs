import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const signingFileMarker =
  'val relayprobeSigningPropertiesFile = rootProject.file("keystore.properties")';
const expectedSigningParts = [
  signingFileMarker,
  'create("relayprobeRelease")',
  'signingConfig = signingConfigs.getByName("relayprobeRelease")',
  'getProperty("keyAlias")',
  'getProperty("keyPassword")',
  'getProperty("storeFile")',
  'getProperty("storePassword")',
];

function findClosingBrace(source, openingBrace) {
  let depth = 0;
  let quote = null;
  let escaped = false;

  for (let index = openingBrace; index < source.length; index += 1) {
    const character = source[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === quote) quote = null;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
    } else if (character === '{') {
      depth += 1;
    } else if (character === '}') {
      depth -= 1;
      if (depth === 0) return index;
    }
  }

  return -1;
}

function findUniqueBlock(source, pattern, description) {
  const matches = [...source.matchAll(pattern)];
  if (matches.length !== 1) {
    throw new Error(`Android Gradle template could not find exactly one ${description}`);
  }
  const openingBrace = source.indexOf('{', matches[0].index);
  const closingBrace = findClosingBrace(source, openingBrace);
  if (closingBrace === -1) {
    throw new Error(`Android Gradle template has an unclosed ${description}`);
  }
  return { blockStart: matches[0].index, openingBrace, closingBrace };
}

function addSigningSupport(source) {
  const existingParts = expectedSigningParts.filter(part => source.includes(part));
  if (existingParts.length === expectedSigningParts.length) return source;
  const existingTemplateParts = [
    /file\("keystore\.properties"\)/,
    /signingConfigs\s*\{/,
    /keyAlias\s*=\s*\w+\.getProperty\("keyAlias"\)/,
    /keyPassword\s*=\s*\w+\.getProperty\("keyPassword"\)/,
    /storeFile\s*=\s*file\(\w+\.getProperty\("storeFile"\)\)/,
    /storePassword\s*=\s*\w+\.getProperty\("storePassword"\)/,
    /signingConfig\s*=\s*signingConfigs\.getByName\("release"\)/,
  ];
  const existingTemplateMatches = existingTemplateParts.filter(pattern => pattern.test(source));
  if (existingTemplateMatches.length === existingTemplateParts.length) return source;
  if (
    existingParts.length > 0
    || existingTemplateMatches.length > 0
    || source.includes('signingPropertiesFile')
  ) {
    throw new Error('Android Gradle template contains a partial release signing setup');
  }

  const android = findUniqueBlock(source, /^[ \t]*android\s*\{/gm, 'android block');
  const buildTypes = findUniqueBlock(
    source.slice(android.openingBrace, android.closingBrace + 1),
    /^[ \t]*buildTypes\s*\{/gm,
    'buildTypes block',
  );
  const buildTypesOffset = android.openingBrace + buildTypes.blockStart;
  const releaseStartPattern = /^[ \t]*getByName\("release"\)\s*\{/gm;
  releaseStartPattern.lastIndex = buildTypesOffset;
  const releaseStart = releaseStartPattern.exec(source);
  if (!releaseStart || releaseStart.index >= android.closingBrace) {
    throw new Error('Android Gradle template could not find the release build type');
  }
  const releaseOpeningBrace = source.indexOf('{', releaseStart.index);
  const releaseClosingBrace = findClosingBrace(source, releaseOpeningBrace);
  if (releaseClosingBrace === -1 || releaseClosingBrace > android.closingBrace) {
    throw new Error('Android Gradle template has an unclosed release build type');
  }

  const propertyLoader = `${signingFileMarker}
val relayprobeSigningProperties = java.util.Properties().apply {
    if (relayprobeSigningPropertiesFile.exists()) {
        relayprobeSigningPropertiesFile.inputStream().use { load(it) }
    }
}

`;
  const signingConfig = `
    signingConfigs {
        if (relayprobeSigningPropertiesFile.exists()) {
            create("relayprobeRelease") {
                keyAlias = relayprobeSigningProperties.getProperty("keyAlias")
                keyPassword = relayprobeSigningProperties.getProperty("keyPassword")
                storeFile = file(relayprobeSigningProperties.getProperty("storeFile"))
                storePassword = relayprobeSigningProperties.getProperty("storePassword")
            }
        }
    }`;
  const releaseConfig = `
            if (relayprobeSigningPropertiesFile.exists()) {
                signingConfig = signingConfigs.getByName("relayprobeRelease")
            }`;

  return `${source.slice(0, android.blockStart)}${propertyLoader}${source.slice(android.blockStart, android.openingBrace + 1)}${signingConfig}${source.slice(android.openingBrace + 1, releaseClosingBrace)}${releaseConfig}${source.slice(releaseClosingBrace)}`;
}

export async function configureAndroidReleaseSigning(repositoryRoot) {
  const gradlePath = path.join(
    repositoryRoot,
    'apps',
    'desktop',
    'src-tauri',
    'gen',
    'android',
    'app',
    'build.gradle.kts',
  );
  const current = await readFile(gradlePath, 'utf8');
  const updated = addSigningSupport(current);
  if (updated === current) return 'unchanged';
  await writeFile(gradlePath, updated, 'utf8');
  return 'configured';
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const repositoryRoot = path.resolve(process.argv[2] ?? process.cwd());
  const result = await configureAndroidReleaseSigning(repositoryRoot);
  console.log(
    result === 'configured'
      ? 'Configured Android release signing from the local keystore.properties file.'
      : 'Android release signing was already configured.',
  );
}
