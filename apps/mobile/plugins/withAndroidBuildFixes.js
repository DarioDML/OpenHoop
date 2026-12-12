const fs = require('node:fs');
const path = require('node:path');
const { withDangerousMod, withGradleProperties } = require('expo/config-plugins');

const INTERNET = '<uses-permission android:name="android.permission.INTERNET"/>';
const MIN_CMAKE = [3, 31];
// Gradle 9.7 and later bundle Kotlin 2.4, which the Kotlin 2.2 compiler of the React Native and Expo build plugins cannot read.
const GRADLE_VERSION = '9.6.1';
const GRADLE_SHA256 = '9c0f7faeeb306cb14e4279a3e084ca6b596894089a0638e68a07c945a32c9e14';

function addDebugOnlyInternet(platformRoot) {
  const manifestPath = path.join(platformRoot, 'app', 'src', 'debug', 'AndroidManifest.xml');
  if (!fs.existsSync(manifestPath)) return;
  const xml = fs.readFileSync(manifestPath, 'utf8');
  if (xml.includes('android.permission.INTERNET')) return;
  fs.writeFileSync(manifestPath, xml.replace(/(\s*)<application/, `$1${INTERNET}\n$1<application`));
}

function parseVersion(name) {
  return name.split('.').map((part) => Number.parseInt(part, 10) || 0);
}

function atLeast(version, minimum) {
  for (let i = 0; i < minimum.length; i += 1) {
    const v = version[i] ?? 0;
    if (v !== minimum[i]) return v > minimum[i];
  }
  return true;
}

function useLongPathAwareCmake(platformRoot) {
  if (process.platform !== 'win32') return;
  const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
  if (!sdk) return;
  const cmakeRoot = path.join(sdk, 'cmake');
  if (!fs.existsSync(cmakeRoot)) return;
  const candidates = fs
    .readdirSync(cmakeRoot)
    .filter((name) => atLeast(parseVersion(name), MIN_CMAKE))
    .sort((a, b) => (atLeast(parseVersion(a), parseVersion(b)) ? -1 : 1));
  const chosen = candidates[0];
  if (!chosen) return;
  const propertiesPath = path.join(platformRoot, 'local.properties');
  const existing = fs.existsSync(propertiesPath) ? fs.readFileSync(propertiesPath, 'utf8') : '';
  if (/^cmake\.dir=/m.test(existing)) return;
  const dir = path.join(cmakeRoot, chosen).split(path.sep).join('/');
  fs.writeFileSync(propertiesPath, `${existing}${existing && !existing.endsWith('\n') ? '\n' : ''}cmake.dir=${dir}\n`);
}

/** @param {string} properties @returns {string} */
function useGradleVersion(properties) {
  const current = /^distributionUrl=.*\/gradle-([\d.]+)-(?:bin|all)\.zip$/m.exec(properties);
  if (!current) throw new Error('withAndroidBuildFixes: gradle-wrapper.properties no longer has the expected distributionUrl');
  if (atLeast(parseVersion(current[1]), parseVersion(GRADLE_VERSION))) return properties;
  return properties
    .replace(/^distributionSha256Sum=.*\n?/m, '')
    .replace(current[0], `distributionSha256Sum=${GRADLE_SHA256}\ndistributionUrl=https\\://services.gradle.org/distributions/gradle-${GRADLE_VERSION}-bin.zip`);
}

function updateGradleWrapper(platformRoot) {
  const wrapperPath = path.join(platformRoot, 'gradle', 'wrapper', 'gradle-wrapper.properties');
  fs.writeFileSync(wrapperPath, useGradleVersion(fs.readFileSync(wrapperPath, 'utf8')));
}

const UNUSED_IMAGE_CODECS = ['expo.gif.enabled', 'expo.webp.enabled'];

function withoutUnusedImageCodecs(config) {
  return withGradleProperties(config, (modConfig) => {
    for (const key of UNUSED_IMAGE_CODECS) {
      const existing = modConfig.modResults.find((item) => item.type === 'property' && item.key === key);
      if (existing) existing.value = 'false';
      else modConfig.modResults.push({ type: 'property', key, value: 'false' });
    }
    return modConfig;
  });
}

module.exports = function withAndroidBuildFixes(config) {
  return withDangerousMod(withoutUnusedImageCodecs(config), [
    'android',
    (modConfig) => {
      const root = modConfig.modRequest.platformProjectRoot;
      addDebugOnlyInternet(root);
      useLongPathAwareCmake(root);
      updateGradleWrapper(root);
      return modConfig;
    },
  ]);
};
module.exports.useGradleVersion = useGradleVersion;
