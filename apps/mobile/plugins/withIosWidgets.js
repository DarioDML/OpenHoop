const fs = require('node:fs');
const path = require('node:path');
const { withDangerousMod, withXcodeProject } = require('expo/config-plugins');
const plist = require('@expo/plist').default;

const TARGET = 'OpenHoopWidgets';
const SOURCE_DIR = 'ios-widgets';
const FONT = 'node_modules/@expo-google-fonts/barlow-condensed/700Bold/BarlowCondensed_700Bold.ttf';
const DEPLOYMENT_TARGET = '16.4';

function appGroupsOf(config) {
  const groups = config.ios?.entitlements?.['com.apple.security.application-groups'];
  if (!Array.isArray(groups) || groups.length === 0) throw new Error('withIosWidgets: app.json must set the app group entitlement for iOS');
  return groups;
}

function swiftFiles(projectRoot) {
  return fs
    .readdirSync(path.join(projectRoot, SOURCE_DIR))
    .filter((name) => name.endsWith('.swift'))
    .sort();
}

function infoPlist(config) {
  return {
    CFBundleDevelopmentRegion: '$(DEVELOPMENT_LANGUAGE)',
    CFBundleDisplayName: 'OpenHoop',
    CFBundleExecutable: '$(EXECUTABLE_NAME)',
    CFBundleIdentifier: '$(PRODUCT_BUNDLE_IDENTIFIER)',
    CFBundleInfoDictionaryVersion: '6.0',
    CFBundleName: '$(PRODUCT_NAME)',
    CFBundlePackageType: 'XPC!',
    CFBundleShortVersionString: config.version,
    CFBundleVersion: config.ios?.buildNumber ?? '1',
    NSExtension: { NSExtensionPointIdentifier: 'com.apple.widgetkit-extension' },
    UIAppFonts: [path.basename(FONT)],
  };
}

function withWidgetFiles(config) {
  return withDangerousMod(config, [
    'ios',
    (modConfig) => {
      const { projectRoot, platformProjectRoot } = modConfig.modRequest;
      const target = path.join(platformProjectRoot, TARGET);
      fs.rmSync(target, { recursive: true, force: true });
      fs.mkdirSync(target, { recursive: true });
      for (const name of swiftFiles(projectRoot)) fs.copyFileSync(path.join(projectRoot, SOURCE_DIR, name), path.join(target, name));
      fs.copyFileSync(path.join(projectRoot, FONT), path.join(target, path.basename(FONT)));
      fs.writeFileSync(path.join(target, 'Info.plist'), plist.build(infoPlist(modConfig)));
      fs.writeFileSync(
        path.join(target, `${TARGET}.entitlements`),
        plist.build({ 'com.apple.security.application-groups': appGroupsOf(modConfig) }),
      );
      return modConfig;
    },
  ]);
}

function addWidgetTarget(project, { bundleIdentifier, version, buildNumber, sources }) {
  if (project.pbxTargetByName(TARGET) || project.pbxTargetByName(`"${TARGET}"`)) return project;
  const objects = project.hash.project.objects;
  objects.PBXTargetDependency = objects.PBXTargetDependency ?? {};
  objects.PBXContainerItemProxy = objects.PBXContainerItemProxy ?? {};

  const target = project.addTarget(TARGET, 'app_extension', TARGET, `${bundleIdentifier}.widgets`);
  project.addBuildPhase(sources, 'PBXSourcesBuildPhase', 'Sources', target.uuid);
  project.addBuildPhase([path.basename(FONT)], 'PBXResourcesBuildPhase', 'Resources', target.uuid);
  project.addBuildPhase([], 'PBXFrameworksBuildPhase', 'Frameworks', target.uuid);

  const group = project.addPbxGroup([...sources, path.basename(FONT), 'Info.plist', `${TARGET}.entitlements`], TARGET, TARGET);
  const mainGroup = project.getFirstProject().firstProject.mainGroup;
  project.addToPbxGroup(group.uuid, mainGroup);

  const configurations = project.pbxXCBuildConfigurationSection();
  const list = project.pbxXCConfigurationList()[target.pbxNativeTarget.buildConfigurationList];
  for (const { value } of list.buildConfigurations) {
    const settings = configurations[value].buildSettings;
    Object.assign(settings, {
      APPLICATION_EXTENSION_API_ONLY: 'YES',
      CODE_SIGN_ENTITLEMENTS: `"${TARGET}/${TARGET}.entitlements"`,
      CURRENT_PROJECT_VERSION: `"${buildNumber}"`,
      GENERATE_INFOPLIST_FILE: 'NO',
      INFOPLIST_FILE: `"${TARGET}/Info.plist"`,
      IPHONEOS_DEPLOYMENT_TARGET: DEPLOYMENT_TARGET,
      LD_RUNPATH_SEARCH_PATHS: '"$(inherited) @executable_path/Frameworks @executable_path/../../Frameworks"',
      MARKETING_VERSION: `"${version}"`,
      SKIP_INSTALL: 'YES',
      SWIFT_VERSION: '5.0',
      TARGETED_DEVICE_FAMILY: '"1"',
    });
  }
  return project;
}

function withWidgetTarget(config) {
  return withXcodeProject(config, (modConfig) => {
    const bundleIdentifier = modConfig.ios?.bundleIdentifier;
    if (!bundleIdentifier) throw new Error('withIosWidgets: app.json must set ios.bundleIdentifier');
    addWidgetTarget(modConfig.modResults, {
      bundleIdentifier,
      version: modConfig.version,
      buildNumber: modConfig.ios?.buildNumber ?? '1',
      sources: swiftFiles(modConfig.modRequest.projectRoot),
    });
    return modConfig;
  });
}

module.exports = function withIosWidgets(config) {
  return withWidgetTarget(withWidgetFiles(config));
};

module.exports.addWidgetTarget = addWidgetTarget;
module.exports.infoPlist = infoPlist;
