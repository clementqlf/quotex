import { NativeModules, Platform } from 'react-native';

import { isValidShareToken } from '@/src/shared/lib/shareDeepLink';
import { parseSharedPayload, SharedPayload } from './sharedPayload';

type QuotexShareNativeModule = {
  consumeSharedPayload: (token: string) => Promise<unknown>;
  acknowledgeSharedPayload: (token: string) => Promise<unknown>;
};

const nativeModule = Platform.OS === 'ios'
  ? NativeModules.QuotexShareModule as QuotexShareNativeModule | undefined
  : undefined;

const getNativeModule = (): QuotexShareNativeModule => {
  if (!nativeModule) {
    throw new Error('Le partage natif est disponible uniquement dans un build iOS de Quotex.');
  }
  return nativeModule;
};

export const consumeSharedPayload = async (token: string): Promise<SharedPayload> => {
  if (!isValidShareToken(token)) {
    throw new Error('identifiant de partage invalide.');
  }

  const result = await getNativeModule().consumeSharedPayload(token);
  return parseSharedPayload(result);
};

export const acknowledgeSharedPayload = async (token: string): Promise<void> => {
  if (!isValidShareToken(token)) {
    throw new Error('identifiant de partage invalide.');
  }

  if (nativeModule) {
    await nativeModule.acknowledgeSharedPayload(token);
  }
};
