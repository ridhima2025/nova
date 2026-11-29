import { createContext, useContext, useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react';
import { emergencyRevision } from './cloud/emergency';
import { CloudError, createCloudClient, type SupabaseClient } from './cloud/client';
import { sessionVault } from './cloud/session-vault';
import { diff, emptyRecords, merge, normalize, project, restore, SyncConflict, withoutDefaults, type Records } from './cloud/records';
import { emptyData, type Data } from './model';
import { clearStorage, readData, writeData } from './storage';

type CloudState = {
  status: 'unconfigured' | 'local' | 'authenticating' | 'code-sent' | 'signed-in' |
    'restoring' | 'pending' | 'syncing' | 'synced' | 'offline' | 'conflict' | 'error';
  userId?: string;
  message?: string;
  conflicts?: string[];
};
type Cloud = CloudState & {
  configured: boolean;
  syncEnabled: boolean;
  guestImported: boolean;
  pendingPhone?: string;
  persistenceWarning?: string;
  disableSync: () => Promise<void>;
  sendCode: (phone: string, register?: boolean) => Promise<void>;
  verifyCode: (phone: string, code: string) => Promise<void>;
  authenticateAccount: (action: (client: SupabaseClient) => Promise<string | undefined>) => Promise<boolean>;
  emailClient?: SupabaseClient;
  enableSync: (options: { consent: true; importGuest?: boolean }) => Promise<void>;
  syncNow: () => Promise<void>;
  emergency: <T>(action: string, payload?: Record<string, unknown>) => Promise<T>;
  community: <T>(action: string, payload?: Record<string, unknown>) => Promise<T>;
  service: <T>(action: string, payload?: Record<string, unknown>) => Promise<T>;
  signOut: () => Promise<void>;
};
type Account = { scope: string; owner: string; data: Data; baseline?: Records; enabled: boolean; imported?: boolean };
type Store = {
  data: Data;
  dataScope: string;
  ready: boolean;
  error: string;
  clearError: () => void;
  update: (change: (data: Data) => Data) => Promise<boolean>;
  reset: () => Promise<boolean>;
  cloud: Cloud;
};
const Context = createContext<Store | null>(null);

function parseData(raw: string | null) {
  if (!raw) return emptyData();
  const stored = JSON.parse(raw) as Data;
  if (stored.version !== 1) throw new Error('Unsupported NOVA data version.');
  return stored;
}

export function NovaProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState(emptyData);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [setup] = useState(() => {
    try { return { client: createCloudClient(sessionVault) }; }
    catch { return { message: 'Check the Supabase URL and publishable key.' }; }
  });
  const client = setup.client;
  const [cloudState, setCloudState] = useState<CloudState>({
    status: setup.message ? 'error' : client ? 'restoring' : 'unconfigured', message: setup.message,
  });
  const [pendingPhone, setPendingPhone] = useState<string>();
  const [owner, setOwner] = useState<string>();
  const guest = useRef(data);
  const account = useRef<Account | undefined>(undefined);
  const writable = useRef(false);
  const queue = useRef(Promise.resolve());
  const syncing = useRef(false);
  const authEpoch = useRef(0);

  function serialize<T>(work: () => Promise<T>) {
    const task = queue.current.then(work);
    queue.current = task.then(() => {}, () => {});
    return task;
  }

  async function saveAccount(target: Account, next: Data, baseline = target.baseline) {
    await writeData(JSON.stringify({ data: next, baseline, enabled: target.enabled, imported: target.imported }), target.scope);
    target.data = next;
    target.baseline = baseline;
    if (account.current === target) setData(next);
  }

  async function update(change: (data: Data) => Data) {
    const target = account.current;
    try {
      await serialize(async () => {
        if (!writable.current || target !== account.current) throw new Error('Local data is unavailable or the account changed.');
        const previous = target?.data ?? guest.current;
        const next = emergencyRevision(previous, change(previous));
        if (target) {
          const changed = target.enabled && Object.keys(diff(project(target.data), project(next))).length > 0;
          await saveAccount(target, next);
          if (changed) setCloudState(state => state.status === 'offline' || state.status === 'conflict'
            ? state : { status: 'pending', userId: target.owner });
        }
        else {
          await writeData(JSON.stringify(next));
          guest.current = next;
          setData(next);
        }
        setError('');
      });
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'NOVA could not save your changes.');
      return false;
    }
  }

  function localState() { setCloudState({ status: client ? 'local' : setup.message ? 'error' : 'unconfigured', message: setup.message }); }
  function authFailure(failure: unknown) {
    return failure instanceof Error ? failure.message : 'Supabase authentication failed.';
  }

  async function sendCode(phone: string, register = true) {
    if (!client) throw new Error('Supabase is not configured.');
    const epoch = authEpoch.current;
    setCloudState({ status: 'authenticating', userId: client.userId });
    try {
      await client.sendCode(phone, register);
      if (epoch === authEpoch.current) {
        setPendingPhone(phone.trim());
        setCloudState({ status: 'code-sent', userId: client.userId });
      }
    } catch (failure) {
      if (epoch === authEpoch.current) setCloudState({ status: 'error', userId: client.userId, message: authFailure(failure) });
      throw failure;
    }
  }

  async function authenticateAccount(action: (client: SupabaseClient) => Promise<string | undefined>) {
    if (!client) throw new Error('Supabase is not configured.');
    const epoch = ++authEpoch.current;
    setCloudState({ status: 'authenticating', userId: client.userId });
    try {
      const userId = await action(client);
      if (epoch !== authEpoch.current) return false;
      if (!userId) { localState(); return false; }
      setPendingPhone(undefined);
      try {
        await openCachedAccount(userId, epoch);
        if (epoch === authEpoch.current) { setCloudState({ status: 'signed-in', userId }); void syncNow(); }
      } catch (failure) {
        if (epoch === authEpoch.current) setCloudState({ status: 'error', userId, message: authFailure(failure) });
      }
      return true;
    } catch (failure) {
      if (epoch === authEpoch.current) setCloudState({ status: 'error', userId: client.userId, message: authFailure(failure) });
      throw failure;
    }
  }

  async function readAccount(userId: string) {
    const scope = 'account-' + userId;
    const raw = await readData(scope);
    if (!raw) return undefined;
    const cache = JSON.parse(raw) as Omit<Account, 'scope' | 'owner'>;
    if (cache.data?.version !== 1) throw new Error('Account cache could not be read.');
    return { ...cache, scope, owner: userId, enabled: cache.enabled === true,
      baseline: cache.baseline ? normalize({ revision: 0, records: cache.baseline }).records : undefined };
  }

  function activate(target: Account) {
    account.current = target;
    setData(target.data);
    setOwner(target.enabled ? target.owner : undefined);
  }

  async function openCachedAccount(userId: string, epoch: number) {
    await serialize(async () => {
      if (!writable.current) return;
      const scope = 'account-' + userId;
      const target = await readAccount(userId) ?? { scope, owner: userId, data: emptyData(), enabled: false };
      if (client?.userId === userId && authEpoch.current === epoch) activate(target);
    });
  }

  async function disableSync() {
    await serialize(async () => {
      const target = account.current;
      if (!target || !target.enabled) return;
      const next = { ...target, enabled: false };
      await saveAccount(next, next.data);
      activate(next);
      setCloudState({ status: 'signed-in', userId: next.owner });
    });
  }

  async function enableSync({ consent, importGuest }: { consent: true; importGuest?: boolean }) {
    const userId = client?.userId;
    if (consent !== true || !userId) throw new Error('Sign in and explicitly consent before enabling cloud sync.');
    try {
      await serialize(async () => {
        if (!writable.current || client.userId !== userId) throw new Error('Local data is unavailable or the account changed.');
        const cached = account.current ?? await readAccount(userId);
        if (cached?.enabled) return;
        const target: Account = { ...(cached ?? { scope: 'account-' + userId, owner: userId, data: emptyData() }), enabled: true };
        if (importGuest && !target.imported) {
          const imported = merge(project(emptyData()), project(target.data), project(guest.current));
          target.data = restore(imported, target.data);
          target.imported = true;
        }
        if (client.userId !== userId) throw new Error('The account changed.');
        await saveAccount(target, target.data);
        if (client.userId !== userId) return;
        activate(target);
        setCloudState({ status: 'pending', userId });
      });
      await syncNow();
    } catch (failure) {
      if (client.userId === userId) setCloudState({
        status: failure instanceof SyncConflict ? 'conflict' : 'error', userId, message: authFailure(failure),
        conflicts: failure instanceof SyncConflict ? failure.records : undefined,
      });
      throw failure;
    }
  }

  async function syncNow() {
    const target = account.current;
    if (!client || !target?.enabled || syncing.current || client.userId !== target.owner) return;
    syncing.current = true;
    setCloudState({ status: 'syncing', userId: target.owner });
    try {
      const remote = normalize(await client.pull());
      const outgoing = await serialize(async () => {
        if (account.current !== target || client.userId !== target.owner) return;
        const local = !target.baseline && remote.revision > 0 ? withoutDefaults(target.data) : project(target.data);
        const combined = merge(target.baseline ?? emptyRecords(), local, remote.records);
        const next = emergencyRevision(target.data, restore(combined, target.data));
        // Persist the rebase before sending it, so retries never lose pending writes.
        await saveAccount(target, next, remote.records);
        return project(next);
      });
      if (!outgoing || account.current !== target || client.userId !== target.owner) return;
      const changes = diff(remote.records, outgoing);
      if (Object.keys(changes).length) {
        const revision = await client.apply(remote.revision, changes);
        if (revision !== remote.revision + 1) throw new Error('Unexpected cloud revision.');
        await serialize(async () => {
          if (account.current === target && client.userId === target.owner) await saveAccount(target, target.data, outgoing);
        });
      }
      if (account.current === target) {
        const dirty = Object.keys(diff(target.baseline ?? emptyRecords(), project(target.data))).length > 0;
        setCloudState({ status: dirty ? 'pending' : 'synced', userId: target.owner });
      }
    } catch (failure) {
      if (account.current !== target) return;
      const status = failure instanceof SyncConflict ? 'conflict' :
        failure instanceof CloudError && failure.status === 0 ? 'offline' :
        failure instanceof CloudError && failure.code === '40001' ? 'pending' : 'error';
      setCloudState({
        status, userId: target.owner, message: authFailure(failure),
        conflicts: failure instanceof SyncConflict ? failure.records : undefined,
      });
    } finally { syncing.current = false; }
  }

  const openFromEffect = useEffectEvent(openCachedAccount);
  const syncFromEffect = useEffectEvent(syncNow);

  useEffect(() => {
    let alive = true;
    readData().then(raw => {
      if (!alive) return;
      guest.current = parseData(raw);
      setData(guest.current);
      writable.current = true;
    }).catch(() => {
      if (alive) setError('Saved data could not be opened. Editing is unavailable until it can be read.');
    }).finally(() => {
      if (!alive) return;
      setReady(true);
      if (!client) return;
      const epoch = authEpoch.current;
      void client.restoreSession().then(async result => {
        if (!alive || epoch !== authEpoch.current) return;
        const userId = client.userId;
        if (!userId) {
          setCloudState({ status: 'local', message: result === 'expired' ? 'Your session expired. Sign in again.' : undefined });
          return;
        }
        await openFromEffect(userId, epoch);
        if (!alive || epoch !== authEpoch.current) return;
        setCloudState({ status: result === 'offline' ? 'offline' : 'signed-in', userId });
        if (result !== 'offline') await syncFromEffect();
      }).catch(failure => {
        if (alive && epoch === authEpoch.current) setCloudState({ status: 'error', userId: client.userId, message: authFailure(failure) });
      });
    });
    return () => { alive = false; };
  }, [client]);

  useEffect(() => {
    if (!owner) return;
    const interval = setInterval(() => { void syncFromEffect(); }, 20_000);
    return () => clearInterval(interval);
  }, [owner]);

  async function signOut() {
    const epoch = ++authEpoch.current;
    setPendingPhone(undefined);
    const token = account.current?.data.emergencyPushToken;
    const revoke = (async () => {
      let removed = true;
      if (token) {
        try { await client?.emergency('remove-device', { token }); }
        catch { removed = false; }
      }
      await client?.signOut();
      return removed;
    })().catch(() => false);
    await serialize(async () => {
      account.current = undefined;
      setOwner(undefined);
      setData(guest.current);
      localState();
    });
    if (await revoke === false && authEpoch.current === epoch) setCloudState({
      status: 'local', message: client?.persistenceWarning ?
        'Signed out for this app session. Saved sign-in could not be cleared.' :
        'Signed out on this device. Server revocation could not be confirmed.',
    });
  }

  async function reset() {
    try {
      void signOut();
      await serialize(async () => {
        await clearStorage();
        writable.current = true;
        guest.current = emptyData();
        setData(guest.current);
        setError('');
      });
      return true;
    } catch {
      setError('NOVA could not clear local data.');
      return false;
    }
  }

  return <Context.Provider value={{ data, dataScope: account.current?.owner ?? 'guest', ready, error, clearError: () => setError(''), update, reset,
    cloud: { ...cloudState, configured: !!client, syncEnabled: !!account.current?.enabled, guestImported: !!account.current?.imported, pendingPhone,
      persistenceWarning: client?.persistenceWarning ?? (client && !client.persistent ? 'This build keeps sign-in for the current app session only.' : undefined),
      emergency: async (action, payload) => {
        if (!client?.userId || client.userId !== cloudState.userId || account.current?.owner !== client.userId) {
          throw new Error('The emergency alert account is no longer active.');
        }
        return client.emergency(action, payload);
      },
      community: async (action, payload) => {
        if (!client?.userId) throw new Error('Sign in to use shared Circle.');
        return client.community(action, payload);
      },
      service: async (action, payload) => {
        if (!client?.userId) throw new Error('Sign in to use this service.');
        return client.service(action, payload);
      },
      disableSync, sendCode, authenticateAccount, emailClient: client,
      verifyCode: async (phone, code) => { await authenticateAccount(current => current.verifyCode(phone, code)); },
      enableSync, syncNow, signOut } }}>
    {children}
  </Context.Provider>;
}

export function useNova() {
  const value = useContext(Context);
  if (!value) throw new Error('NOVA storage provider is missing.');
  return value;
}
