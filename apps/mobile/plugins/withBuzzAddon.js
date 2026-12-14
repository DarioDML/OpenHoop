const { withSettingsGradle } = require('expo/config-plugins');

const INCLUDE_APP = "include ':app'";
const ADD_ON = `include ':buzz-addon'
project(':buzz-addon').projectDir = new File(rootDir, '../buzz-addon')`;

/** @param {string} gradle @returns {string} */
function applyBuzzAddon(gradle) {
  if (gradle.includes(ADD_ON)) return gradle;
  if (!gradle.includes(INCLUDE_APP)) throw new Error('withBuzzAddon: android/settings.gradle no longer includes the app');
  return gradle.replace(INCLUDE_APP, `${INCLUDE_APP}\n${ADD_ON}`);
}

module.exports = function withBuzzAddon(config) {
  return withSettingsGradle(config, (modConfig) => {
    modConfig.modResults.contents = applyBuzzAddon(modConfig.modResults.contents);
    return modConfig;
  });
};

module.exports.applyBuzzAddon = applyBuzzAddon;
