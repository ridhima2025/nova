/// <reference lib="deno.ns" />

type Job = { id: string; phone: string; capability: string };
type Pending = { id: string; provider_id: string };
const providerStates = new Set(['queued','in-progress','completed','busy','no-answer','failed']);
const safeSid = /^[A-Za-z0-9_-]{1,100}$/;
const safePhone = /^\+91[6-9]\d{9}$/;

export function exotelConfig() {
  if (Deno.env.get('NOVA_EXOTEL_NO_CHARGE_CONFIRMED') !== 'true') return;
  const sid = Deno.env.get('EXOTEL_ACCOUNT_SID');
  const key = Deno.env.get('EXOTEL_API_KEY');
  const token = Deno.env.get('EXOTEL_API_TOKEN');
  const caller = Deno.env.get('EXOTEL_CALLER_ID');
  const stream = Deno.env.get('NOVA_EXOTEL_STREAM_URL');
  const host = Deno.env.get('EXOTEL_API_HOST') ?? 'api.in.exotel.com';
  if (host !== 'api.in.exotel.com' && host !== 'api.exotel.com') return;
  if (!sid || !safeSid.test(sid) || !key || !token || !caller || !/^\+?\d{8,15}$/.test(caller) || !stream) return;
  const endpoint = new URL(stream);
  if (endpoint.protocol !== 'wss:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash ||
      endpoint.pathname !== '/media' || endpoint.href.length > 350) return;
  return { base: `https://${host}/v1/Accounts/${sid}`, caller, endpoint, auth: 'Basic ' + btoa(key + ':' + token) };
}
type Config = NonNullable<ReturnType<typeof exotelConfig>>;

export async function agentAvailable(config: Config) {
  try {
    const health = new URL('/health', config.endpoint);
    // URL.protocol cannot convert a WebSocket URL on all implementations.
    const response = await fetch('https://' + health.host + health.pathname,
      { redirect: 'error', signal: AbortSignal.timeout(4000) });
    return response.ok && (await response.json()).agent === 'nova-exotel-v1';
  } catch { return false; }
}

async function callDatabase<T>(routine: string, body: Record<string, unknown>, cancellation?: AbortSignal) {
  const url = Deno.env.get('SUPABASE_URL');
  const role = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !role) throw new Error('Call database unavailable');
  const timeout = AbortSignal.timeout(5000);
  const signal = cancellation ? AbortSignal.any([timeout, cancellation]) : timeout;
  const result = await fetch(url + '/rest/v1/rpc/' + routine, { method: 'POST', redirect: 'error',
    signal, headers: { apikey: role, Authorization: 'Bearer ' + role, 'Content-Type': 'application/json' },
    body: JSON.stringify(body) });
  if (!result.ok) throw new Error('Call database unavailable');
  return await result.json() as T;
}

export function callRpc<T>(action: string, payload: Record<string, unknown> = {}, cancellation?: AbortSignal) {
  return callDatabase<T>('nova_call_worker', { action, payload }, cancellation);
}

export function contactCallAllowed(id: string, signal: AbortSignal) {
  return callDatabase<boolean>('nova_contact_call_allowed', { attempt_id: id }, signal);
}

export function connectRequest(config: Config, job: Job) {
  if (!safePhone.test(job.phone)) throw new Error('Invalid verified destination');
  const media = new URL(config.endpoint);
  media.searchParams.set('sample-rate', '8000');
  media.searchParams.set('attempt', job.id);
  media.searchParams.set('token', job.capability);
  const body = new FormData();
  for (const [name, value] of Object.entries({
    From: job.phone, CallerId: config.caller, StreamUrl: media.href, StreamType: 'bidirectional',
    Record: 'false', TimeLimit: '70', CustomField: job.id,
  })) body.set(name, value);
  return { url: config.base + '/Calls/connect', body };
}

function providerResult(value: { Call?: { Sid?: string; Status?: string } }) {
  const providerId = value?.Call?.Sid;
  const status = value?.Call?.Status?.toLowerCase();
  return providerId && safeSid.test(providerId) && status && providerStates.has(status) ? { providerId, status } : undefined;
}

export async function submitExotel(config: Config, job: Job) {
  if (!await callRpc<boolean>('dispatch', { id: job.id })) return { id: job.id, status: 'not-submitted' };
  let result: { providerId?: string; status: string } = { status: 'unknown' };
  try {
    const request = connectRequest(config, job);
    const response = await fetch(request.url, {
      method: 'POST', headers: { Authorization: config.auth, Accept: 'application/json' },
      body: request.body, signal: AbortSignal.timeout(10000), redirect: 'error',
    });
    if (response.ok) result = providerResult(await response.json()) ?? result;
    else if ([400, 401, 402, 403, 404, 422, 429].includes(response.status)) result = { status: 'failed' };
  } catch { /* Ambiguous submission is never retried. */ }
  await callRpc('status', { id: job.id, ...result });
  return { id: job.id, status: result.status, providerId: result.providerId };
}

export async function runExotel(config: Config, owners: string[], automatic: boolean) {
  const pending = await callRpc<Pending[]>('poll');
  await Promise.allSettled(pending.map(async job => {
    if (!safeSid.test(job.provider_id)) return;
    const response = await fetch(config.base + '/Calls/' + job.provider_id + '.json', {
      headers: { Authorization: config.auth, Accept: 'application/json' },
      signal: AbortSignal.timeout(5000), redirect: 'error',
    });
    if (!response.ok) return;
    const result = providerResult(await response.json());
    if (result?.providerId === job.provider_id) await callRpc('status', { id: job.id, ...result });
  }));
  if (!automatic || !owners.length || !await agentAvailable(config)) return;
  const job = await callRpc<Job | null>('next', { owners });
  if (job) await submitExotel(config, job);
}
