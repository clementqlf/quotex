import { parseSharedPayload } from '../sharedPayload';

const token = '123e4567-e89b-12d3-a456-426614174000';

describe('parseSharedPayload', () => {
  it('valide une citation texte consommée nativement', () => {
    expect(parseSharedPayload({ token, kind: 'text', text: 'Le texte partagé' })).toEqual({
      token,
      kind: 'text',
      text: 'Le texte partagé',
    });
  });

  it('valide le chemin d’une image returned by the native store', () => {
    expect(parseSharedPayload({ token, kind: 'image', imagePath: `/tmp/image-${token}.jpg` })).toEqual({
      token,
      kind: 'image',
      imagePath: `/tmp/image-${token}.jpg`,
    });
  });

  it('accepte aussi une chaîne JSON pour les fixtures de test', () => {
    expect(parseSharedPayload(JSON.stringify({ token, kind: 'text', text: 'Citation' }))).toEqual({
      token,
      kind: 'text',
      text: 'Citation',
    });
  });

  it('refuse un token absent ou invalide', () => {
    expect(() => parseSharedPayload({ kind: 'text', text: 'Citation' })).toThrow('identifiant');
    expect(() => parseSharedPayload({ token: '../secret', kind: 'text', text: 'Citation' })).toThrow('identifiant');
  });

  it('refuse un chemin d’image avec traversal', () => {
    expect(() => parseSharedPayload({ token, kind: 'image', imagePath: '/tmp/../secret' })).toThrow('chemin');
  });

  it('refuse un payload sans contenu exploitable', () => {
    expect(() => parseSharedPayload({ token, kind: 'text', text: ' ' })).toThrow(
      'ni texte ni image'
    );
  });

  it('refuse un JSON invalide', () => {
    expect(() => parseSharedPayload('not-json')).toThrow('illisible');
  });
});
