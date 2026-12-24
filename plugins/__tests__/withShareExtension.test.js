const { ensureShareURLSchemes } = require('../withShareExtension');

const getSchemes = (infoPlist) =>
  infoPlist.CFBundleURLTypes.flatMap((entry) => entry.CFBundleURLSchemes);

describe('ensureShareURLSchemes', () => {
  it('ajoute les schemes de partage sans supprimer les schemes existants', () => {
    const initial = {
      CFBundleURLTypes: [
        { CFBundleURLSchemes: ['quotex', 'com.quotex.mobile'] },
        { CFBundleURLSchemes: ['com.googleusercontent.example'] },
      ],
    };

    const result = ensureShareURLSchemes(initial);

    expect(getSchemes(result)).toEqual([
      'quotex',
      'com.quotex.mobile',
      'com.googleusercontent.example',
      'quotex-dev',
    ]);
    expect(ensureShareURLSchemes(result)).toEqual(result);
  });

  it('ne duplique pas les schemes déjà déclarés', () => {
    const initial = {
      CFBundleURLTypes: [{ CFBundleURLSchemes: ['quotex', 'quotex-dev'] }],
    };

    expect(ensureShareURLSchemes(initial)).toEqual(initial);
  });
});
