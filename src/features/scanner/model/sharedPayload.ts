import { isValidShareToken } from '@/src/shared/lib/shareDeepLink';

export type SharedPayload =
  | { token: string; kind: 'text'; text: string }
  | { token: string; kind: 'image'; imagePath: string };

const isSafeImagePath = (path: string): boolean => {
  if (!path.startsWith('/') || path.includes('\0')) {
    return false;
  }

  return !path.split(/[\\/]/).includes('..');
};

export const parseSharedPayload = (input: unknown): SharedPayload => {
  let value: unknown = input;

  if (typeof input === 'string') {
    try {
      value = JSON.parse(input);
    } catch {
      throw new Error('Le contenu partagé est illisible.');
    }
  }

  if (!value || typeof value !== 'object') {
    throw new Error('Le contenu partagé est vide.');
  }

  const payload = value as Record<string, unknown>;

  if (!isValidShareToken(payload.token)) {
    throw new Error('identifiant de partage invalide.');
  }

  if (
    payload.kind === 'text' &&
    typeof payload.text === 'string' &&
    payload.text.trim().length > 0
  ) {
    return { token: payload.token, kind: 'text', text: payload.text };
  }

  if (
    payload.kind === 'image' &&
    typeof payload.imagePath === 'string' &&
    payload.imagePath.trim().length > 0
  ) {
    if (!isSafeImagePath(payload.imagePath)) {
      throw new Error('chemin d’image invalide.');
    }
    return { token: payload.token, kind: 'image', imagePath: payload.imagePath };
  }

  throw new Error('Le contenu partagé ne contient ni texte ni image exploitable.');
};
