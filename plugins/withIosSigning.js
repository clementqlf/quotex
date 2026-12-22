const { withDangerousMod, withXcodeProject, IOSConfig } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

const DEBUG_ENTITLEMENTS = 'Quotex/Quotex.entitlements';
const RELEASE_ENTITLEMENTS = 'Quotex/Quotex.Release.entitlements';

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function toPlistXml(entitlements) {
  const entries = Object.entries(entitlements).map(([key, value]) => {
    const escapedKey = escapeXml(key);
    if (Array.isArray(value)) {
      const items = value.map((item) => `    <string>${escapeXml(item)}</string>`).join('\n');
      return `  <key>${escapedKey}</key>\n  <array>\n${items}\n  </array>`;
    }
    if (typeof value === 'boolean') {
      return `  <key>${escapedKey}</key>\n  <${value ? 'true' : 'false'}/>`;
    }
    return `  <key>${escapedKey}</key>\n  <string>${escapeXml(value)}</string>`;
  });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    ...entries,
    '</dict>',
    '</plist>',
    '',
  ].join('\n');
}

function getEntitlements(config, apsEnvironment) {
  const { 'aps-environment': _ignored, ...base } = config.ios?.entitlements ?? {};
  const entitlements = { ...base };

  if (config.ios?.usesAppleSignIn && !entitlements['com.apple.developer.applesignin']) {
    entitlements['com.apple.developer.applesignin'] = ['Default'];
  }

  return { ...entitlements, 'aps-environment': apsEnvironment };
}

function withIosSigningFiles(config) {
  return withDangerousMod(config, [
    'ios',
    async (config) => {
      const iosRoot = path.join(config.modRequest.projectRoot, 'ios');
      const files = [
        [DEBUG_ENTITLEMENTS, getEntitlements(config, 'development')],
        [RELEASE_ENTITLEMENTS, getEntitlements(config, 'production')],
      ];

      for (const [relativePath, entitlements] of files) {
        const filePath = path.join(iosRoot, relativePath);
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, toPlistXml(entitlements));
      }

      return config;
    },
  ]);
}

function withIosSigningXcodeProject(config) {
  return withXcodeProject(config, (config) => {
    const project = config.modResults;
    const [, target] = IOSConfig.Target.findFirstNativeTarget(project);
    const configurations = IOSConfig.XcodeUtils.getBuildConfigurationsForListId(
      project,
      target.buildConfigurationList
    );

    for (const [, buildConfiguration] of configurations) {
      const name = buildConfiguration.name;
      if (name === 'Debug') {
        buildConfiguration.buildSettings.CODE_SIGN_ENTITLEMENTS = DEBUG_ENTITLEMENTS;
      } else if (name === 'Release') {
        buildConfiguration.buildSettings.CODE_SIGN_ENTITLEMENTS = RELEASE_ENTITLEMENTS;
      }
    }

    return config;
  });
}

module.exports = function withIosSigning(config) {
  config = withIosSigningFiles(config);
  config = withIosSigningXcodeProject(config);
  return config;
};
