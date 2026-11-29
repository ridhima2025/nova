import type { Patch, Snapshot } from './records';
import type { SessionVault } from './session-vault.types';

const validId = (value: string) => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);

type SavedSession = { userId: string; refresh: string };
type Session = { access_token: string; refresh_token: string; expires_in: number; user: { id: string } };
export class CloudError extends Error {
  constructor(readonly status: number, readonly code?: string, readonly requestId?: string) {
    super(status === 0 ? 'Cannot reach Supabase. Check your connection and try again.' :
      code === 'otp_expired' ? 'The code is incorrect or expired. Check it or request a new one.' :
      code === 'flow_state_expired' || code === 'flow_state_not_found' ? 'This email link has expired or was already used. Request a new link.' :
      code === 'bad_code_verifier' ? 'Open the latest email link in the same NOVA install or browser where you requested it.' :
      code === 'phone_provider_disabled' ? 'Phone authentication is disabled in Supabase.' :
      code === 'sms_provider_not_configured' ? 'Supabase Auth has no SMS provider configured.' :
      code === 'sms_send_failed' ? 'Supabase could not send the verification SMS. Check the Auth SMS provider and its delivery logs.' :
      code === 'captcha_failed' ? 'Supabase rejected the request because CAPTCHA verification is required or failed.' :
      code === 'validation_failed' ? 'Supabase rejected the request. Check the phone number and try again.' :
      code === 'invalid_credentials' ? 'Check your email and password and try again.' :
      code === 'email_not_confirmed' ? 'Confirm your email before signing in.' :
      code === 'weak_password' ? 'Choose a stronger password and check the project password requirements.' :
      code === 'same_password' ? 'Choose a different password from your current one.' :
      code === 'email_address_not_authorized' || code === 'email_provider_disabled' ? 'This project cannot send authentication email to this address.' :
      code === 'over_email_send_rate_limit' ? 'Supabase reached its email sending limit. Wait before requesting another email.' :
      code === 'call_disabled' ? 'Test calling is disabled on the server.' :
      code === 'call_service_unavailable' ? 'The Exotel voice service is unavailable.' :
      code === 'call_number_or_limit' ? 'A verified Indian mobile is required. The daily call allowance may already be used.' :
      code === 'voice_budget_exhausted' ? 'The voice demo quota has been used. Continue with device speech.' :
      code === 'voice_not_enabled' ? 'Murf is not enabled for this demo account.' :
      code === 'voice_provider_unavailable' ? 'Murf could not process this turn. Check trial access or try device speech.' :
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

  private async request<T>(path: string, body: unknown, access?: string, method = 'POST', timeout = 12_000, cancellation?: AbortSignal): Promise<T> {
    const signal = new AbortController();
    const cancel = () => signal.abort();
    if (cancellation?.aborted) cancel();
    cancellation?.addEventListener('abort', cancel);
    const timer = setTimeout(cancel, timeout);
    try {
      const response = await this.transport(this.url + path, {
        signal: signal.signal, method, redirect: 'error',
        headers: { apikey: this.key, 'Content-Type': 'application/json', ...(access ? { Authorization: 'Bearer ' + access } : {}) },
        body: JSON.stringify(body),
      });
      const text = await response.text();
      let value;
      try { value = text ? JSON.parse(text) : undefined; } catch { if (response.ok) throw new CloudError(response.status); }
      if (!response.ok) {
        const code = [value?.error_code, value?.code].find(item => typeof item === 'string' && /^(?:[a-z][a-z0-9_]{1,63}|[0-9][A-Z0-9]{4}|PGRST[0-9]{3})$/.test(item));
        const requestId = response.headers.get('sb-request-id') ?? response.headers.get('x-request-id');
        let otpCode = code;
        if (path === '/auth/v1/otp' && !code) {
          // Older Auth responses may carry a numeric code and a message instead of an error_code.
          // Classify known messages without displaying provider text, which may contain PII.
          const message = [value?.msg, value?.message, value?.error_description].find(item => typeof item === 'string') ?? '';
          if (/phone (?:authentication|provider|signups?) (?:is|are) disabled/i.test(message)) otpCode = 'phone_provider_disabled';
          else if (/unsupported (?:sms|phone) provider|no sms provider|sms provider (?:is )?not configured/i.test(message)) otpCode = 'sms_provider_not_configured';
          else if (/error sending (?:verification |confirmation )?sms|(?:failed|unable) to send (?:verification |confirmation )?sms/i.test(message)) otpCode = 'sms_send_failed';
          else if (/signups? (?:is |are )?(?:disabled|not allowed)/i.test(message)) otpCode = 'signup_disabled';
        }
        throw new CloudError(response.status, otpCode, requestId && /^[a-z0-9-]{1,64}$/i.test(requestId) ? requestId : undefined);
      }
      return value as T;
    } catch (error) {
      if (error instanceof CloudError) throw error;
      throw new CloudError(0);
    } finally { clearTimeout(timer); cancellation?.removeEventListener('abort', cancel); }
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
    const cleaned = value.trim().replace(/[ ().-]/g, '');
    const phone = /^[6-9]\d{9}$/.test(cleaned) ? '+91' + cleaned :
      /^91[6-9]\d{9}$/.test(cleaned) ? '+' + cleaned : cleaned;
    if (!/^\+[1-9]\d{6,14}$/.test(phone)) throw new Error('Include the country calling code.');
    if (phone.startsWith('+91') && !/^\+91[6-9]\d{9}$/.test(phone)) {
      throw new Error('Enter a 10-digit Indian mobile number starting with 6, 7, 8 or 9.');
    }
    return phone;
  }

  async sendCode(phone: string, register = true) {
    await this.request('/auth/v1/otp', { phone: this.phone(phone), create_user: register, channel: 'sms' });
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

  async signInWithEmail(email: string, password: string) {
    if (this.saved) throw new Error('Sign out before switching accounts.');
    const epoch = ++this.epoch;
    const session = await this.request<Session>('/auth/v1/token?grant_type=password', { email, password });
    return (await this.accept(session, epoch)).user.id;
  }

  async registerEmail(email: string, password: string, redirect: string, challenge: string) {
    if (this.saved) throw new Error('Sign out before creating an account.');
    const epoch = ++this.epoch;
    const result = await this.request<Session | Session['user']>('/auth/v1/signup?redirect_to=' + encodeURIComponent(redirect),
      { email, password, code_challenge: challenge, code_challenge_method: 's256' });
    if (result && 'access_token' in result) return (await this.accept(result, epoch)).user.id;
  }

  async requestPasswordReset(email: string, redirect: string, challenge: string) {
    await this.request('/auth/v1/recover?redirect_to=' + encodeURIComponent(redirect),
      { email, code_challenge: challenge, code_challenge_method: 's256' });
  }

  async exchangeEmailCode(code: string, verifier: string) {
    const session = await this.request<Session>('/auth/v1/token?grant_type=pkce', { auth_code: code, code_verifier: verifier });
    if (!session?.access_token) throw new Error('This email link could not be verified.');
    return session.access_token;
  }

  async confirmEmailWithCode(email: string, token: string) {
    if (this.saved) throw new Error('Sign out before confirming another account.');
    if (!/^\d{6,10}$/.test(token)) throw new Error('Enter the numeric code from the confirmation email.');
    const session = await this.request<Session>('/auth/v1/verify', { email, token, type: 'email' });
    if (!session?.access_token) throw new Error('Supabase did not confirm this email. Try the latest code.');
    await this.releaseEmailGrant(session.access_token);
  }

  async updateRecoveredPassword(access: string, password: string) {
    await this.request('/auth/v1/user', { password }, access, 'PUT');
    // The recovery grant is separate from NOVA's persistent account session.
    await this.releaseEmailGrant(access);
  }

  async releaseEmailGrant(access: string) {
    await this.request('/auth/v1/logout?scope=local', {}, access).catch(() => {});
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
  community<T>(action: string, payload: Record<string, unknown> = {}) {
    return this.rpc<T>('nova_community', { action, payload });
  }

  async sendEmergencyPhoneCode(phone: string) {
    await this.request('/auth/v1/user', { phone: this.phone(phone) }, await this.access(), 'PUT');
  }

  async verifyEmergencyPhone(phone: string, code: string) {
    if (!/^\d{6}$/.test(code)) throw new Error('Enter the six-digit SMS code.');
    const saved = this.saved;
    if (!saved) throw new CloudError(401);
    const epoch = this.epoch;
    const result = await this.request<Session>('/auth/v1/verify',
      { phone: this.phone(phone), token: code, type: 'phone_change' }, await this.access());
    await this.accept(result, epoch, saved.userId);
  }

  emergency<T>(action: string, payload: Record<string, unknown> = {}) {
    return this.rpc<T>('nova_emergency', { action, payload });
  }

  callConsent(enable: boolean | null) {
    return this.rpc<boolean>('nova_call_consent', { enable });
  }

  myCalls() {
    return this.rpc<{ id: string; purpose: string; status: string; outcome?: string; requested_at: string }[]>('nova_my_calls', {});
  }

  smsConsent(enable: boolean | null) {
    return this.rpc<boolean>('nova_sms_consent', { enable });
  }

  mySms() {
    return this.rpc<{ id: string; status: string; requested_at: string }[]>('nova_my_sms', {});
  }

  async voice<T>(action: string, payload: Record<string, unknown>, signal?: AbortSignal) {
    const epoch = this.epoch;
    const access = await this.access();
    if (epoch !== this.epoch || signal?.aborted) throw new CloudError(401);
    const result = await this.request<T>('/functions/v1/nova-voice', { ...payload, action }, access, 'POST', 22_000, signal);
    if (epoch !== this.epoch || signal?.aborted) throw new CloudError(401);
    return result;
  }

  recordVoiceCheck(journey: string, turn: string, outcome: string) {
    return this.rpc<boolean>('nova_record_voice_check', { journey, turn, outcome });
  }

  async service<T>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
    const epoch = this.epoch;
    const access = await this.access();
    if (epoch !== this.epoch) throw new CloudError(401);
    const result = await this.request<T>('/functions/v1/nova-services', { ...payload, action }, access);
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
