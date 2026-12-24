const {
  ensureShareURLSchemes,
  shareURLSchemeForBundleIdentifier,
} = require('../withShareExtension');

const getSchemes = (infoPlist) =>
  infoPlist.CFBundleURLTypes.flatMap((entry) => entry.CFBundleURLSchemes);

describe('ensureShareURLSchemes', () => {
  it('uses the build-configuration-specific share scheme and preserves other schemes', () => {
    const initial = {
      CFBundleURLTypes: [
        { CFBundleURLSchemes: ['quotex', 'com.quotex.mobile'] },
        { CFBundleURLSchemes: ['com.googleusercontent.example'] },
        { CFBundleURLSchemes: ['quotex-dev'] },
      ],
    };

    const result = ensureShareURLSchemes(initial);

    expect(getSchemes(result)).toContain('$(QUOTEX_URL_SCHEME)');
    expect(getSchemes(result)).not.toContain('quotex');
    expect(getSchemes(result)).not.toContain('quotex-dev');
    expect(getSchemes(result)).toContain('com.quotex.mobile');
    expect(getSchemes(result)).toContain('com.googleusercontent.example');
    expect(ensureShareURLSchemes(result)).toEqual(result);
  });

  it('selects the matching share scheme for each app bundle identifier', () => {
    expect(shareURLSchemeForBundleIdentifier('com.quotex.mobile.dev')).toBe('quotex-dev');
    expect(shareURLSchemeForBundleIdentifier('com.quotex.mobile')).toBe('quotex');
  });
});
