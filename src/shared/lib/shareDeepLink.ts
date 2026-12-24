const SHARE_TOKEN_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isValidShareToken = (value: unknown): value is string =>
  typeof value === 'string' && SHARE_TOKEN_PATTERN.test(value);

export const getSharedRoute = (token: string) => {
  if (!isValidShareToken(token)) {
    throw new Error('identifiant de partage invalide.');
  }

  return {
    pathname: '/shared' as const,
    params: { token },
  };
};
