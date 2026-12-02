/**
 * @jest-environment node
 */
import { compileModsAsync, type ExportedConfig } from 'expo/config-plugins';
import { getPrebuildConfigAsync } from '@expo/prebuild-config';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import appJson from '../app.json';
import withNoAndroidBackup, { DOMAINS, RULES, rulesXml } from '../plugins/withNoAndroidBackup';

const PROJECT = join(__dirname, '..');

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function field(value: unknown, ...keys: (string | number)[]): unknown {
  let at: unknown = value;
  for (const key of keys) {
    if (typeof key === 'number') at = Array.isArray(at) ? at[key] : undefined;
    else at = isRecord(at) ? at[key] : undefined;
  }
  return at;
}

/** The manifest the whole plugin chain of app.json and app.config produces, as `expo config --type introspect` shows it. */
async function generatedApplication(): Promise<Record<string, unknown>> {
  const { exp } = await getPrebuildConfigAsync(PROJECT, { platforms: ['android'] });
  const config = await compileModsAsync(exp, { projectRoot: PROJECT, platforms: ['android'], introspect: true, assertMissingModProviders: false });
  const attributes = field(config._internal, 'modResults', 'android', 'manifest', 'manifest', 'application', 0, '$');
  if (!isRecord(attributes)) throw new Error('the generated manifest has no <application>');
  return attributes;
}

describe('Android backup and device transfer', () => {
  it('are off in the manifest the build generates, with rules that keep every file out of a transfer', async () => {
    const application = await generatedApplication();
    expect(application['android:allowBackup']).toBe('false');
    expect(application['android:dataExtractionRules']).toBe(RULES);
    expect(application['android:fullBackupContent']).toBeUndefined();
  }, 60_000);

  it('are set off in app.json, and the secure store adds no backup rules of its own', () => {
    expect(appJson.expo.android.allowBackup).toBe(false);
    expect(appJson.expo.plugins).toContain('./plugins/withNoAndroidBackup');
    const secureStore = appJson.expo.plugins.find((entry) => Array.isArray(entry) && entry[0] === 'expo-secure-store');
    expect(field(secureStore, 1)).toMatchObject({ configureAndroidBackup: false });
  });

  it('exclude every storage place from cloud backup and from a device transfer', () => {
    const xml = rulesXml();
    for (const section of ['cloud-backup', 'device-transfer']) {
      const body = new RegExp(`<${section}>([\\s\\S]*?)</${section}>`).exec(xml)?.[1] ?? '';
      expect([...body.matchAll(/<exclude domain="([a-z_]+)" path="\." \/>/g)].map((match) => match[1])).toEqual(DOMAINS);
      expect(body).not.toContain('<include');
    }
  });

  it('writes the rules into the Android resources at prebuild', async () => {
    const root = mkdtempSync(join(tmpdir(), 'openhoop-android-'));
    try {
      const config: ExportedConfig = withNoAndroidBackup({ name: 'OpenHoop', slug: 'openhoop' });
      const dangerous = config.mods?.android?.dangerous;
      if (dangerous === undefined) throw new Error('the plugin writes no file');
      await dangerous({
        ...config,
        modResults: {},
        modRawConfig: { name: 'OpenHoop', slug: 'openhoop' },
        modRequest: { projectRoot: root, platformProjectRoot: join(root, 'android'), modName: 'dangerous', platform: 'android', introspect: false, ignoreExistingNativeFiles: false },
      });
      expect(readFileSync(join(root, 'android', 'app', 'src', 'main', 'res', 'xml', 'openhoop_data_extraction_rules.xml'), 'utf8')).toBe(rulesXml());
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
