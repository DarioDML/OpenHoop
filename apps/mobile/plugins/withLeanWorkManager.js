const { withAndroidManifest } = require('expo/config-plugins');

// WorkManager declares a foreground service without a type, used only for long-running or pre-Android-12 expedited
// work, and an exported diagnostics receiver. Neither the background sync nor the widgets use them.
const REMOVED_COMPONENTS = {
  service: ['androidx.work.impl.foreground.SystemForegroundService'],
  receiver: ['androidx.work.impl.diagnostics.DiagnosticsReceiver'],
};

function applyLeanWorkManager(manifest) {
  manifest.manifest.$ = { ...manifest.manifest.$, 'xmlns:tools': 'http://schemas.android.com/tools' };
  const application = manifest.manifest.application?.[0];
  if (!application) throw new Error('withLeanWorkManager: AndroidManifest.xml has no <application>');
  for (const [kind, names] of Object.entries(REMOVED_COMPONENTS)) {
    const existing = application[kind] ?? [];
    const present = new Set(existing.map((entry) => entry.$?.['android:name']));
    application[kind] = [...existing, ...names.filter((name) => !present.has(name)).map((name) => ({ $: { 'android:name': name, 'tools:node': 'remove' } }))];
  }
  return manifest;
}

module.exports = function withLeanWorkManager(config) {
  return withAndroidManifest(config, (modConfig) => {
    modConfig.modResults = applyLeanWorkManager(modConfig.modResults);
    return modConfig;
  });
};

module.exports.applyLeanWorkManager = applyLeanWorkManager;
module.exports.REMOVED_COMPONENTS = REMOVED_COMPONENTS;
