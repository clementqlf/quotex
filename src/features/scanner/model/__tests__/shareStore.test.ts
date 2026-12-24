import { acknowledgeSharedPayload, consumeSharedPayload } from '../shareStore';

describe('shareStore token validation', () => {
  it('refuse de consommer un token invalide', async () => {
    await expect(consumeSharedPayload('../secret')).rejects.toThrow('identifiant');
  });

  it('refuse d’accuser réception d’un token invalide', async () => {
    await expect(acknowledgeSharedPayload('../secret')).rejects.toThrow('identifiant');
  });
});
