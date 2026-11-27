import type { SessionVault } from './session-vault.types';

export function sessionVault(origin: string): SessionVault | undefined {
  if (typeof window === 'undefined') return undefined;
  const key = 'nova.auth.' + origin;
  return {
    read: async () => localStorage.getItem(key),
    write: async value => { localStorage.setItem(key, value); },
    clear: async () => { localStorage.removeItem(key); },
  };
}
