const fs = require('node:fs');
const path = require('node:path');
const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

// android:allowBackup="false" ends cloud backup, but from Android 12 a device-to-device transfer still follows the
// data extraction rules, so those exclude every place an app can store files.
const RULES_NAME = 'openhoop_data_extraction_rules';
const RULES = `@xml/${RULES_NAME}`;
const DOMAINS = ['root', 'file', 'database', 'sharedpref', 'external', 'device_root', 'device_file', 'device_database', 'device_sharedpref'];

function rulesXml() {
  const excludes = DOMAINS.map((domain) => `    <exclude domain="${domain}" path="." />`).join('\n');
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<data-extraction-rules>',
    '  <cloud-backup>',
    excludes,
    '  </cloud-backup>',
    '  <device-transfer>',
    excludes,
    '  </device-transfer>',
    '</data-extraction-rules>',
    '',
  ].join('\n');
}

function applyNoBackup(manifest) {
  const application = manifest.manifest.application?.[0];
  if (!application) throw new Error('withNoAndroidBackup: AndroidManifest.xml has no <application>');
  const { 'android:fullBackupContent': _rulesForOldAndroid, ...rest } = application.$ ?? {};
  application.$ = { ...rest, 'android:allowBackup': 'false', 'android:dataExtractionRules': RULES };
  return manifest;
}

module.exports = function withNoAndroidBackup(config) {
  const withManifest = withAndroidManifest(config, (modConfig) => {
    modConfig.modResults = applyNoBackup(modConfig.modResults);
    return modConfig;
  });
  return withDangerousMod(withManifest, [
    'android',
    (modConfig) => {
      const folder = path.join(modConfig.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'xml');
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(path.join(folder, `${RULES_NAME}.xml`), rulesXml());
      return modConfig;
    },
  ]);
};

module.exports.applyNoBackup = applyNoBackup;
module.exports.rulesXml = rulesXml;
module.exports.DOMAINS = DOMAINS;
module.exports.RULES = RULES;
