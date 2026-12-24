const {
  withDangerousMod,
  withInfoPlist,
  withXcodeProject,
  IOSConfig,
} = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');
const PBXFile = require('xcode/lib/pbxFile');

const EXTENSION_NAME = 'QuotexShareExtension';
const EXTENSION_FILES = [
  'ShareViewController.swift',
  'Info.plist',
  'QuotexShareExtension.entitlements',
];
const APP_SOURCE_FILES = ['QuotexShareModule.m'];
const SHARE_URL_SCHEMES = ['quotex', 'quotex-dev'];
const SHARE_URL_SCHEME_BUILD_SETTING = '$(QUOTEX_URL_SCHEME)';

function shareURLSchemeForBundleIdentifier(bundleIdentifier) {
  return String(bundleIdentifier ?? '').includes('.dev') ? 'quotex-dev' : 'quotex';
}

function ensureShareURLSchemes(infoPlist) {
  const urlTypes = (infoPlist.CFBundleURLTypes ?? [])
    .map((urlType) => ({
      ...urlType,
      CFBundleURLSchemes: (urlType.CFBundleURLSchemes ?? []).filter(
        (scheme) => !SHARE_URL_SCHEMES.includes(scheme)
      ),
    }))
    .filter((urlType) => urlType.CFBundleURLSchemes.length > 0);

  return IOSConfig.Scheme.appendScheme(SHARE_URL_SCHEME_BUILD_SETTING, {
    ...infoPlist,
    CFBundleURLTypes: urlTypes,
  });
}

function withShareURLSchemes(config) {
  return withInfoPlist(config, (config) => {
    config.modResults = ensureShareURLSchemes(config.modResults);
    return config;
  });
}

function withShareExtensionFiles(config) {
  return withDangerousMod(config, [
    'ios',
    async (config) => {
      const projectRoot = config.modRequest.projectRoot;
      const sourceDirectory = path.join(projectRoot, 'native', 'ios', EXTENSION_NAME);
      const targetDirectory = path.join(projectRoot, 'ios', EXTENSION_NAME);
      fs.mkdirSync(targetDirectory, { recursive: true });

      for (const fileName of EXTENSION_FILES) {
        fs.copyFileSync(
          path.join(sourceDirectory, fileName),
          path.join(targetDirectory, fileName)
        );
      }

      const projectName = config.modRequest.projectName || 'Quotex';
      const appTargetDirectory = path.join(projectRoot, 'ios', projectName);
      fs.mkdirSync(appTargetDirectory, { recursive: true });
      for (const fileName of APP_SOURCE_FILES) {
        fs.copyFileSync(
          path.join(projectRoot, 'native', 'ios', fileName),
          path.join(appTargetDirectory, fileName)
        );
      }

      return config;
    },
  ]);
}

function findExtensionTarget(project) {
  const unquote = (value) => String(value ?? '').replace(/^"|"$/g, '');
  return Object.entries(project.pbxNativeTargetSection()).find(
    ([key, target]) =>
      !key.endsWith('_comment') &&
      unquote(target.productType) === 'com.apple.product-type.app-extension' &&
      unquote(target.name) === EXTENSION_NAME
  );
}

function addFileReference(project, filePath, groupKey) {
  const file = new PBXFile(filePath);
  file.fileRef = project.generateUuid();
  file.uuid = project.generateUuid();
  project.addToPbxFileReferenceSection(file);
  project.addToPbxGroup(file, groupKey);
}

function removeUndefinedValues(value) {
  if (Array.isArray(value)) {
    value.forEach(removeUndefinedValues);
    return;
  }

  if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) {
      if (typeof value[key] === 'undefined') {
        delete value[key];
      } else {
        removeUndefinedValues(value[key]);
      }
    }
  }
}

function addShareExtensionTarget(project) {
  if (findExtensionTarget(project)) {
    return;
  }

  const [, appTarget] = IOSConfig.Target.findFirstNativeTarget(project);
  const appConfigurations = IOSConfig.XcodeUtils.getBuildConfigurationsForListId(
    project,
    appTarget.buildConfigurationList
  );
  const appBundleIds = {};
  let developmentTeam = 'L78W8ABCPQ';

  for (const [, configuration] of appConfigurations) {
    appBundleIds[configuration.name] = configuration.buildSettings.PRODUCT_BUNDLE_IDENTIFIER;
    developmentTeam = configuration.buildSettings.DEVELOPMENT_TEAM || developmentTeam;
  }

  const rootGroupKey = project.getFirstProject().firstProject.mainGroup;
  const objects = project.hash.project.objects;
  objects.PBXTargetDependency ||= {};
  objects.PBXContainerItemProxy ||= {};
  const target = project.addTarget(
    EXTENSION_NAME,
    'app_extension',
    EXTENSION_NAME,
    appBundleIds.Release ? `${appBundleIds.Release}.share` : 'com.quotex.mobile.share'
  );

  const configurations = IOSConfig.XcodeUtils.getBuildConfigurationsForListId(
    project,
    target.pbxNativeTarget.buildConfigurationList
  );

  for (const [, configuration] of configurations) {
    const appBundleId = appBundleIds[configuration.name] || appBundleIds.Release;
    configuration.buildSettings = {
      ...configuration.buildSettings,
      CODE_SIGN_ENTITLEMENTS: `${EXTENSION_NAME}/QuotexShareExtension.entitlements`,
      CODE_SIGN_STYLE: 'Automatic',
      CURRENT_PROJECT_VERSION: '1',
      DEVELOPMENT_TEAM: developmentTeam,
      INFOPLIST_FILE: `${EXTENSION_NAME}/Info.plist`,
      IPHONEOS_DEPLOYMENT_TARGET: '16.4',
      MARKETING_VERSION: '1.0.0',
      PRODUCT_BUNDLE_IDENTIFIER: appBundleId ? `${appBundleId}.share` : 'com.quotex.mobile.share',
      SKIP_INSTALL: 'YES',
      SWIFT_VERSION: '5.0',
      TARGETED_DEVICE_FAMILY: '"1,2"',
    };
  }

  project.addBuildPhase([], 'PBXSourcesBuildPhase', 'Sources', target.uuid);
  project.addBuildPhase([], 'PBXFrameworksBuildPhase', 'Frameworks', target.uuid);
  project.addBuildPhase([], 'PBXResourcesBuildPhase', 'Resources', target.uuid);
  project.addSourceFile(
    `${EXTENSION_NAME}/ShareViewController.swift`,
    { target: target.uuid },
    rootGroupKey
  );
  addFileReference(project, `${EXTENSION_NAME}/Info.plist`, rootGroupKey);
  addFileReference(
    project,
    `${EXTENSION_NAME}/QuotexShareExtension.entitlements`,
    rootGroupKey
  );
}

function ensureAppSourceFiles(project, projectName) {
  const [, appTarget] = IOSConfig.Target.findFirstNativeTarget(project);
  const rootGroupKey = project.getFirstProject().firstProject.mainGroup;

  for (const fileName of APP_SOURCE_FILES) {
    const filePath = `${projectName}/${fileName}`;
    const exists = Object.values(project.pbxFileReferenceSection()).some(
      (reference) => reference.path === filePath
    );
    if (!exists) {
      project.addSourceFile(filePath, { target: appTarget.uuid }, rootGroupKey);
    }
  }
}

function configureAppShareURLScheme(project) {
  const [, appTarget] = IOSConfig.Target.findFirstNativeTarget(project);
  const configurations = IOSConfig.XcodeUtils.getBuildConfigurationsForListId(
    project,
    appTarget.buildConfigurationList
  );

  for (const [, configuration] of configurations) {
    configuration.buildSettings = {
      ...configuration.buildSettings,
      QUOTEX_URL_SCHEME: shareURLSchemeForBundleIdentifier(
        configuration.buildSettings.PRODUCT_BUNDLE_IDENTIFIER
      ),
    };
  }
}

function withShareExtensionXcodeProject(config) {
  return withXcodeProject(config, (config) => {
    const projectName = config.modRequest.projectName || 'Quotex';
    configureAppShareURLScheme(config.modResults);
    addShareExtensionTarget(config.modResults);
    ensureAppSourceFiles(config.modResults, projectName);
    removeUndefinedValues(config.modResults.hash.project.objects);
    return config;
  });
}

module.exports = function withShareExtension(config) {
  config = withShareExtensionFiles(config);
  config = withShareURLSchemes(config);
  config = withShareExtensionXcodeProject(config);
  return config;
};

module.exports.addShareExtensionTarget = addShareExtensionTarget;
module.exports.ensureAppSourceFiles = ensureAppSourceFiles;
module.exports.ensureShareURLSchemes = ensureShareURLSchemes;
module.exports.removeUndefinedValues = removeUndefinedValues;
module.exports.shareURLSchemeForBundleIdentifier = shareURLSchemeForBundleIdentifier;
