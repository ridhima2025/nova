import * as SecureStore from 'expo-secure-store';
import type { SessionVault } from './session-vault.types';

export function sessionVault(origin: string): SessionVault {
  const key = 'nova.auth.' + encodeURIComponent(origin).replace(/%/g, '_');
  return {
    read: () => SecureStore.getItemAsync(key),
    write: value => SecureStore.setItemAsync(key, value),
    clear: () => SecureStore.deleteItemAsync(key),
  };
}
