import type { Patch, Snapshot } from './records';
import type { SessionVault } from './session-vault.types';

const validId = (value: string) => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);

type SavedSession = { userId: string; refresh: string };
type Session = { access_token: string; refresh_token: string; expires_in: number; user: { id: string } };
export class CloudError extends Error {
  constructor(readonly status: number, readonly code?: string) {
    super(status === 0 ? 'Cannot reach Supabase. Check your connection and try again.' :
      code === 'otp_expired' ? 'The code is incorrect or expired. Check it or request a new one.' :
      code === 'phone_provider_disabled' || code === 'sms_send_failed' ? 'SMS sign-in is unavailable. Check the Supabase phone provider setup.' :
      status === 429 ? 'Too many attempts. Wait before trying again.' :
      code === 'signup_disabled' || code === 'user_not_found' ? 'No eligible account was found or registration is disabled.' : 'Supabase request failed.');
  }
}

export class SupabaseClient {
  private session?: Session;
  private expires = 0;
  private saved?: SavedSession;
  private writes = Promise.resolve();
  persistenceWarning?: string;
  private epoch = 0;
  private refreshing?: Promise<string>;
  constructor(private url: string, private key: string, private transport = fetch, private vault?: SessionVault) {
    const origin = new URL(url);
    if (origin.protocol !== 'https:' || origin.origin !== url.replace(/\/$/, '') ||
        origin.hostname === 'your_project_ref.supabase.co' ||
        !/^sb_publishable_[\w-]+$/.test(key) || key.endsWith('REPLACE_ME')) {
      throw new Error('Use the HTTPS project URL and a Supabase publishable key.');
    }
    this.url = origin.origin;
  }
  get userId() { return this.saved?.userId; }
  get persistent() { return !!this.vault; }

  private async request<T>(path: string, body: unknown, access?: string): Promise<T> {
    const signal = new AbortController();
    const timer = setTimeout(() => signal.abort(), 12_000);
    try {
      const response = await this.transport(this.url + path, {
        signal: signal.signal, method: 'POST', redirect: 'error',
        headers: { apikey: this.key, 'Content-Type': 'application/json', ...(access ? { Authorization: 'Bearer ' + access } : {}) },
        body: JSON.stringify(body),
      });
      const text = await response.text();
      let value;
      try { value = text ? JSON.parse(text) : undefined; } catch { if (response.ok) throw new CloudError(response.status); }
      if (!response.ok) throw new CloudError(response.status, value?.code ?? value?.error_code);
      return value as T;
    } catch (error) {
      if (error instanceof CloudError) throw error;
      throw new CloudError(0);
    } finally { clearTimeout(timer); }
  }

  private async accept(value: Session, epoch: number, expectedUser?: string) {
    if (this.epoch !== epoch) throw new CloudError(401);
    if (!value?.access_token || !value.refresh_token || !Number.isFinite(value.expires_in) ||
        !validId(value.user?.id ?? '') || (expectedUser && expectedUser !== value.user.id)) {
      throw new Error('Invalid Supabase session.');
    }
    this.session = value;
    this.expires = Date.now() + value.expires_in * 1000;
    this.saved = { userId: value.user.id, refresh: value.refresh_token };
    const saved = this.saved;
    await this.persist(() => this.vault?.write(JSON.stringify(saved)));
    if (this.epoch !== epoch) throw new CloudError(401);
    return value;
  }

  private async persist(work: () => Promise<void> | undefined, strict = false) {
    const task = this.writes.then(work);
    this.writes = task.then(() => {}, () => {});
    try { await task; this.persistenceWarning = undefined; }
    catch (error) {
      this.persistenceWarning = 'Session storage is unavailable. Sign-in may not persist after closing NOVA.';
      if (strict) throw error;
    }
  }

  async restoreSession() {
    const epoch = this.epoch;
    let raw: string | null | undefined;
    try { raw = await this.vault?.read(); }
    catch { this.persistenceWarning = 'Saved sign-in could not be opened.'; return 'local'; }
    if (!raw || this.epoch !== epoch) return 'local';
    try {
      const saved = JSON.parse(raw) as SavedSession;
      if (!validId(saved.userId) || typeof saved.refresh !== 'string' || !saved.refresh) throw new Error('Invalid saved session');
      this.saved = saved;
      await this.access();
      return 'signed-in';
    } catch (error) {
      if (epoch !== this.epoch) return 'local';
      if (error instanceof CloudError && (error.status === 0 || error.status >= 500 || error.status === 429)) return 'offline';
      this.forget();
      await this.persist(() => this.vault?.clear());
      return 'expired';
    }
  }

  private phone(value: string) {
    const phone = value.trim().replace(/[ ().-]/g, '');
    if (!/^\+[1-9]\d{6,14}$/.test(phone)) throw new Error('Include the country calling code.');
    return phone;
  }

  async sendCode(phone: string, register = true) {
    await this.request('/auth/v1/otp', { phone: this.phone(phone), create_user: register });
  }
  async verifyCode(phone: string, token: string) {
    if (this.saved || !/^\d{6}$/.test(token.trim())) throw new Error('Sign out first or enter a valid six-digit code.');
    const epoch = ++this.epoch;
    const number = this.phone(phone);
    try {
      const session = await this.request<Session>('/auth/v1/verify', { phone: number, token: token.trim(), type: 'sms' });
      return (await this.accept(session, epoch)).user.id;
    } catch (error) {
      if (error instanceof CloudError && [400, 401, 403, 422].includes(error.status) && !error.code) {
        throw new CloudError(error.status, 'otp_expired');
      }
      throw error;
    }
  }

  private async access() {
    const saved = this.saved;
    if (!saved) throw new CloudError(401);
    if (this.session && this.expires > Date.now() + 30_000) return this.session.access_token;
    if (!this.refreshing) {
      const epoch = this.epoch;
      this.refreshing = this.request<Session>('/auth/v1/token?grant_type=refresh_token', { refresh_token: saved.refresh })
        .then(async value => (await this.accept(value, epoch, saved.userId)).access_token)
        .finally(() => { if (this.epoch === epoch) this.refreshing = undefined; });
    }
    return this.refreshing;
  }

  forget() { this.epoch++; this.session = undefined; this.saved = undefined; this.refreshing = undefined; }

  async signOut() {
    const access = this.session?.access_token;
    this.forget();
    const clear = this.persist(() => this.vault?.clear(), true);
    const revoke = access ? this.request('/auth/v1/logout?scope=local', {}, access) : undefined;
    const results = await Promise.allSettled([clear, revoke]);
    for (const result of results) if (result.status === 'rejected') throw result.reason;
  }

  private async rpc<T>(method: string, body: unknown) {
    const epoch = this.epoch;
    const access = await this.access();
    if (epoch !== this.epoch) throw new CloudError(401);
    const result = await this.request<T>('/rest/v1/rpc/' + method, body, access);
    if (epoch !== this.epoch) throw new CloudError(401);
    return result;
  }
  pull() { return this.rpc<Snapshot>('nova_pull', {}); }
  apply(revision: number, changes: Patch) {
    return this.rpc<number>('nova_apply', { expected_revision: revision, changes });
  }
}

export function createCloudClient(vault: (origin: string) => SessionVault | undefined) {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  return url || key ? new SupabaseClient(url ?? '', key ?? '', fetch, url ? vault(url.replace(/\/$/, '')) : undefined) : undefined;
}
