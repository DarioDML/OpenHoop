import appJson from '../app.json';
import appConfig, { buildNumberFor } from '../app.config';
import localeEn from '../locales/en.json';
import localeNl from '../locales/nl.json';
import packageJson from '../package.json';
import { useGradleVersion as withPinnedGradle } from '../plugins/withAndroidBuildFixes';
import { applyReleaseSigning } from '../plugins/withReleaseSigning';
import { removeFetchMode } from '../plugins/withoutFetchBackgroundMode';

const GENERATED_GRADLE = `
android {
    signingConfigs {
        debug {
            storeFile file('debug.keystore')
            storePassword 'android'
            keyAlias 'androiddebugkey'
            keyPassword 'android'
        }
    }
    buildTypes {
        debug {
            signingConfig signingConfigs.debug
        }
        release {
            signingConfig signingConfigs.debug
            minifyEnabled enableMinifyInReleaseBuilds
        }
    }
}
`;

describe('buildNumberFor', () => {
  it('orders versions so every release installs over the previous one', () => {
    expect(buildNumberFor('0.1.0')).toBe(1000);
    expect(buildNumberFor('0.1.1')).toBeGreaterThan(buildNumberFor('0.1.0'));
    expect(buildNumberFor('0.2.0')).toBeGreaterThan(buildNumberFor('0.1.999'));
    expect(buildNumberFor('1.0.0')).toBeGreaterThan(buildNumberFor('0.999.999'));
    expect(buildNumberFor('2.13.7')).toBe(2_013_007);
  });

  it('rejects versions that are not plain major.minor.patch', () => {
    expect(() => buildNumberFor('1.0')).toThrow();
    expect(() => buildNumberFor('1.0.0-beta.1')).toThrow();
    expect(() => buildNumberFor('1.1000.0')).toThrow();
    expect(() => buildNumberFor('2101.0.0')).toThrow();
  });
});

describe('pinned Gradle version', () => {
  const wrapper = (version: string) => `distributionBase=GRADLE_USER_HOME\ndistributionUrl=https\\://services.gradle.org/distributions/gradle-${version}-bin.zip\nvalidateDistributionUrl=true\n`;

  it('moves the generated wrapper to the pinned version and checks its download', () => {
    const pinned = withPinnedGradle(wrapper('9.4.1'));
    expect(pinned).not.toContain('gradle-9.4.1');
    expect(pinned).toMatch(/^distributionUrl=https\\:\/\/services\.gradle\.org\/distributions\/gradle-9\.6\.1-bin\.zip$/m);
    expect(pinned).toMatch(/^distributionSha256Sum=[0-9a-f]{64}$/m);
    expect(withPinnedGradle(pinned)).toBe(pinned);
  });

  it('keeps a newer version that Expo brings itself', () => {
    expect(withPinnedGradle(wrapper('9.10.0'))).toBe(wrapper('9.10.0'));
  });

  it('fails the build when the wrapper file changes shape', () => {
    expect(() => withPinnedGradle('distributionBase=GRADLE_USER_HOME\n')).toThrow('distributionUrl');
  });
});

describe('applyReleaseSigning', () => {
  const gradle = applyReleaseSigning(GENERATED_GRADLE);

  it('signs with the release key when a keystore path is given', () => {
    expect(gradle).toContain("System.getenv('OPENHOOP_KEYSTORE_PATH')");
    expect(gradle).toMatch(/release \{\s*def keystorePath/);
  });

  it('leaves the release APK unsigned when asked, so the key never enters the build job', () => {
    expect(gradle).toContain("System.getenv('OPENHOOP_UNSIGNED_RELEASE') ? null : signingConfigs.debug");
  });

  it('is idempotent', () => {
    expect(applyReleaseSigning(gradle)).toBe(gradle);
  });
});

describe('iOS configuration', () => {
  const ios = appJson.expo.ios;

  it('asks only for the entitlements the app uses', () => {
    expect(Object.keys(ios.entitlements).sort()).toEqual(['com.apple.developer.healthkit', 'com.apple.security.application-groups']);
    expect(ios.entitlements['com.apple.security.application-groups']).toEqual([`group.${ios.bundleIdentifier}`]);
  });

  it('runs in the background only for Bluetooth and a route being recorded', () => {
    expect(ios.infoPlist.UIBackgroundModes).toEqual(['bluetooth-central', 'location']);
  });

  it('drops the background fetch mode the task manager would add', () => {
    expect(appJson.expo.plugins).toContain('./plugins/withoutFetchBackgroundMode');
    expect(removeFetchMode({ UIBackgroundModes: ['bluetooth-central', 'location', 'fetch'] }).UIBackgroundModes).toEqual(['bluetooth-central', 'location']);
    expect(removeFetchMode({}).UIBackgroundModes).toEqual([]);
  });

  it('keeps the background location permission blocked: a route records through a visible foreground service', () => {
    expect(appJson.expo.android.blockedPermissions).toContain('android.permission.ACCESS_BACKGROUND_LOCATION');
    const location = appJson.expo.plugins.find((plugin) => Array.isArray(plugin) && plugin[0] === 'expo-location');
    expect(location?.[1]).toMatchObject({ isAndroidBackgroundLocationEnabled: false, isAndroidForegroundServiceEnabled: true, locationAlwaysPermission: false });
  });

  it('explains every permission in both languages', () => {
    const keys = Object.keys(localeEn.ios).sort();
    expect(Object.keys(localeNl.ios).sort()).toEqual(keys);
    expect(keys).toEqual(
      expect.arrayContaining([
        'NSBluetoothAlwaysUsageDescription',
        'NSCameraUsageDescription',
        'NSHealthShareUsageDescription',
        'NSHealthUpdateUsageDescription',
        'NSLocationWhenInUseUsageDescription',
        'NSMicrophoneUsageDescription',
        'NSSpeechRecognitionUsageDescription',
      ]),
    );
  });
});

type PluginEntry = string | [string, Record<string, unknown>];

function pluginOptions(name: string): Record<string, unknown> | undefined {
  const entry = (appJson.expo.plugins as PluginEntry[]).find((plugin) => (Array.isArray(plugin) ? plugin[0] : plugin) === name);
  return Array.isArray(entry) ? entry[1] : undefined;
}

describe('dictation permissions', () => {
  it('declares the microphone through the speech plugin with honest permission texts', () => {
    const options = pluginOptions('expo-speech-recognition');
    expect(options).toBeDefined();
    for (const text of [options?.microphonePermission, options?.speechRecognitionPermission]) {
      expect(typeof text).toBe('string');
      expect(text).toContain('not saved or sent');
    }
  });

  it('does not block the microphone that dictation needs, and keeps the other blocks', () => {
    const blocked = appJson.expo.android.blockedPermissions;
    expect(blocked).not.toContain('android.permission.RECORD_AUDIO');
    expect(pluginOptions('expo-image-picker')?.microphonePermission).not.toBe(false);
    expect(blocked).toEqual(expect.arrayContaining(['android.permission.ACCESS_NETWORK_STATE', 'android.permission.READ_EXTERNAL_STORAGE', 'android.permission.WRITE_EXTERNAL_STORAGE']));
  });

  it('adds no permission to the explicit list beyond Health Connect access and installing updates', () => {
    expect(appJson.expo.android.permissions.every((permission) => permission.startsWith('android.permission.health.') || permission === 'android.permission.REQUEST_INSTALL_PACKAGES')).toBe(true);
    expect(appJson.expo.android.permissions).toContain('android.permission.REQUEST_INSTALL_PACKAGES');
  });

  it('pins the speech library to an exact version', () => {
    expect(packageJson.dependencies['expo-speech-recognition']).toMatch(/^\d+\.\d+\.\d+$/);
  });
});

describe('release build flag', () => {
  const base = { name: appJson.expo.name, slug: appJson.expo.slug, version: appJson.expo.version, extra: { kept: 'yes' } };
  const saved = process.env.OPENHOOP_UNSIGNED_RELEASE;
  afterEach(() => {
    if (saved === undefined) delete process.env.OPENHOOP_UNSIGNED_RELEASE;
    else process.env.OPENHOOP_UNSIGNED_RELEASE = saved;
  });

  it('marks only the CI release build', () => {
    process.env.OPENHOOP_UNSIGNED_RELEASE = '1';
    expect(appConfig({ config: base, projectRoot: '.', staticConfigPath: null, packageJsonPath: null }).extra).toEqual({ kept: 'yes', releaseBuild: true });
    delete process.env.OPENHOOP_UNSIGNED_RELEASE;
    expect(appConfig({ config: base, projectRoot: '.', staticConfigPath: null, packageJsonPath: null }).extra).toEqual({ kept: 'yes', releaseBuild: false });
  });
});
