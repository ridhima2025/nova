import { requireOptionalNativeModule } from 'expo';
import type { SessionVault } from './session-vault.types';

type SecureStore = {
  getValueWithKeyAsync(key: string, options: Record<string, never>): Promise<string | null>;
  setValueWithKeyAsync(value: string, key: string, options: Record<string, never>): Promise<void>;
  deleteValueWithKeyAsync(key: string, options: Record<string, never>): Promise<void>;
};

export function sessionVault(origin: string): SessionVault | undefined {
  const module = requireOptionalNativeModule<SecureStore>('ExpoSecureStore');
  if (!module) return undefined;
  const key = 'nova.auth.' + encodeURIComponent(origin).replace(/%/g, '_');
  return {
    read: () => module.getValueWithKeyAsync(key, {}),
    write: value => module.setValueWithKeyAsync(value, key, {}),
    clear: () => module.deleteValueWithKeyAsync(key, {}),
  };
}
