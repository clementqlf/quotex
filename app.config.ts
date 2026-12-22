import type { ConfigContext, ExpoConfig } from 'expo/config';

const IS_DEV = process.env.APP_VARIANT === 'development';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: IS_DEV ? 'Quotex (Dev)' : config.name ?? 'Quotex',
  slug: config.slug ?? 'quotex',
  scheme: IS_DEV ? 'quotex-dev' : config.scheme,
  ios: {
    ...config.ios,
    bundleIdentifier: IS_DEV
      ? 'com.quotex.mobile.dev'
      : config.ios?.bundleIdentifier,
  },
  android: {
    ...config.android,
    package: IS_DEV ? 'com.quotex.mobile.dev' : config.android?.package,
  },
});

