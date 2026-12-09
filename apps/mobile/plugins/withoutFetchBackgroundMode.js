const { withInfoPlist } = require('expo/config-plugins');

// expo-task-manager adds the iOS "fetch" background mode for background fetch, which the app does not use:
// its only task is the route recorder, which runs under the "location" mode.
function removeFetchMode(infoPlist) {
  const modes = Array.isArray(infoPlist.UIBackgroundModes) ? infoPlist.UIBackgroundModes : [];
  return { ...infoPlist, UIBackgroundModes: modes.filter((mode) => mode !== 'fetch') };
}

function withoutFetchBackgroundMode(config) {
  return withInfoPlist(config, (modConfig) => {
    modConfig.modResults = removeFetchMode(modConfig.modResults);
    return modConfig;
  });
}

module.exports = withoutFetchBackgroundMode;
module.exports.removeFetchMode = removeFetchMode;
