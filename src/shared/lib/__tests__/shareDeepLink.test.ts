import { getSharedRoute, isValidShareToken } from '../shareDeepLink';

describe('isValidShareToken', () => {
  it('accepte un UUID de partage', () => {
    expect(isValidShareToken('123e4567-e89b-12d3-a456-426614174000')).toBe(true);
  });

  it('refuse les chemins, les chaînes vides et les valeurs non textuelles', () => {
    expect(isValidShareToken('../secret')).toBe(false);
    expect(isValidShareToken('')).toBe(false);
    expect(isValidShareToken(null)).toBe(false);
    expect(isValidShareToken(42)).toBe(false);
  });
});

describe('getSharedRoute', () => {
  it('construit uniquement la route interne attendue', () => {
    const token = '123e4567-e89b-12d3-a456-426614174000';
    expect(getSharedRoute(token)).toEqual({ pathname: '/shared', params: { token } });
  });

  it('refuse un token invalide', () => {
    expect(() => getSharedRoute('../secret')).toThrow('identifiant');
  });
});
