/// <reference lib="deno.ns" />

type Pending = { id: string; phone: string; provider_id: string };
type Job = Omit<Pending, 'provider_id'> & { capability: string };
type Result = { providerId?: string; status: string; detail?: string };
const sidPattern = /^[A-Za-z0-9_-]{1,100}$/;
const phonePattern = /^\+91[6-9]\d{9}$/;
export const jobPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function smsConfig(get = (name: string) => Deno.env.get(name)) {
  if (get('NOVA_EXOTEL_SMS_ENABLED') !== 'true' || get('NOVA_EXOTEL_SMS_NO_CHARGE_CONFIRMED') !== 'true') return;
  const sid = get('EXOTEL_ACCOUNT_SID');
  const key = get('EXOTEL_API_KEY');
  const token = get('EXOTEL_API_TOKEN');
  const sender = get('EXOTEL_SMS_SENDER_ID');
  const entity = get('EXOTEL_SMS_DLT_ENTITY_ID');
  const template = get('EXOTEL_SMS_DLT_TEMPLATE_ID');
  const body = get('EXOTEL_SMS_APPROVED_BODY');
  const url = get('SUPABASE_URL');
  if (!sid || !sidPattern.test(sid) || !key || !token || !sender || !/^[A-Za-z0-9]{6}$/.test(sender) ||
      !entity || !/^\d{10,25}$/.test(entity) || !template || !/^\d{10,25}$/.test(template) ||
      !body || body.length > 160 || !/^[A-Za-z0-9 .,!:?()-]+$/.test(body) || !url) return;
  const callback = new URL('/functions/v1/nova-exotel-sms-status', url);
  if (callback.protocol !== 'https:') return;
  return { sid, base: 'https://api.in.exotel.com/v1/Accounts/' + sid, auth: 'Basic ' + btoa(key + ':' + token), sender, entity, template, body, callback };
}
type Config = NonNullable<ReturnType<typeof smsConfig>>;

export async function smsRpc<T>(action: string, payload: Record<string, unknown> = {}) {
  const url = Deno.env.get('SUPABASE_URL');
  const role = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !role) throw new Error('SMS database unavailable');
  const response = await fetch(url + '/rest/v1/rpc/nova_sms_worker', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
    headers: { apikey: role, Authorization: 'Bearer ' + role, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, payload }),
  });
  if (!response.ok) throw new Error('SMS database unavailable');
  return await response.json() as T;
}

function providerMessage(value: unknown, config: Config, phone: string) {
  const message = (value as { SMSMessage?: Record<string, unknown> } | null)?.SMSMessage;
  if (message?.AccountSid !== config.sid || typeof message.To !== 'string' ||
      '+' + message.To.replace(/^\+/, '') !== phone ||
      typeof message.Sid !== 'string' || !sidPattern.test(message.Sid)) return;
  const code = message.DetailedStatusCode;
  return { providerId: message.Sid, status: message.Status, detailedStatus: message.DetailedStatus,
    detail: typeof code === 'number' || typeof code === 'string' ? String(code) : undefined };
}

export async function submitSms(config: Config, job: Job, transport = fetch): Promise<Result> {
  if (!phonePattern.test(job.phone) || !jobPattern.test(job.id) ||
      !jobPattern.test(job.capability.slice(0,36)) || !jobPattern.test(job.capability.slice(36))) {
    return { status: 'failed', detail: 'invalid-recipient-or-job' };
  }
  const callback = new URL(config.callback);
  callback.searchParams.set('id', job.id);
  callback.searchParams.set('token', job.capability);
  try {
    const response = await transport(config.base + '/Sms/send', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { Authorization: config.auth, Accept: 'application/json' },
      body: new URLSearchParams({ From: config.sender, To: job.phone, Body: config.body,
        DltEntityId: config.entity, DltTemplateId: config.template, SmsType: 'transactional_opt_in',
        StatusCallback: callback.href, CustomField: job.id }),
    });
    if (response.status === 429) return { status: 'rate_limited', detail: 'http-429' };
    if ([400,401,402,403,404,422].includes(response.status)) return { status: 'failed', detail: 'http-' + response.status };
    if (response.ok) {
      const message = providerMessage(await response.json(), config, job.phone);
      if (message) return { providerId: message.providerId, status: 'accepted', detail: message.detail };
    }
  } catch { /* A timeout may mean Exotel accepted the request. Never resend it. */ }
  return { status: 'unknown', detail: 'unconfirmed-submission' };
}

export async function smsStatus(config: Config, job: Pending, transport = fetch): Promise<Result | undefined> {
  if (!sidPattern.test(job.provider_id) || !phonePattern.test(job.phone)) return;
  const response = await transport(config.base + '/SMS/Messages/' + job.provider_id + '.json', {
    redirect: 'error', signal: AbortSignal.timeout(5000),
    headers: { Authorization: config.auth, Accept: 'application/json' },
  });
  if (!response.ok) return;
  const message = providerMessage(await response.json(), config, job.phone);
  if (!message || message.providerId !== job.provider_id) return;
  const { providerId, status, detailedStatus, detail } = message;
  if (status === 'sent' && detailedStatus === 'DELIVERED_TO_HANDSET') return { providerId, status: 'delivered', detail };
  if (status === 'failed' || status === 'failed-dnd' || status === 'failed dnd') return { providerId, status: 'failed', detail };
  return { providerId, status: 'accepted', detail };
}

export async function runSms(config: Config, owners: string[]) {
  const pending = await smsRpc<Pending[]>('poll');
  await Promise.allSettled(pending.map(async job => {
    const result = await smsStatus(config, job);
    if (result) await smsRpc('result', { id: job.id, ...result });
  }));
  if (!owners.length) return;
  const job = await smsRpc<Job | null>('claim', { owners });
  if (job && await smsRpc<boolean>('dispatch', { id: job.id })) {
    await smsRpc('result', { id: job.id, ...await submitSms(config, job) });
  }
}

export async function receiveSmsCallback(request: Request, config: Config, rpc = smsRpc, transport = fetch) {
  const url = new URL(request.url);
  const id = url.searchParams.get('id') ?? '';
  const capability = url.searchParams.get('token') ?? '';
  if (!jobPattern.test(id) || capability.length !== 72 ||
      !jobPattern.test(capability.slice(0,36)) || !jobPattern.test(capability.slice(36))) return new Response(null, { status: 404 });
  if (!request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')) return new Response(null, { status: 415 });
  const reader = request.body?.getReader();
  if (!reader) return new Response(null, { status: 400 });
  const decoder = new TextDecoder();
  let body = '';
  let bytes = 0;
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    bytes += chunk.value.byteLength;
    if (bytes > 4096) { await reader.cancel(); return new Response(null, { status: 413 }); }
    body += decoder.decode(chunk.value, { stream: true });
  }
  const params = new URLSearchParams(body + decoder.decode());
  const providerId = params.get('SmsSid') ?? '';
  if (!sidPattern.test(providerId) || params.get('CustomField') !== id) return new Response(null, { status: 400 });
  const job = await rpc<Pending | null>('callback', { id, providerId, capability });
  if (!job) return new Response(null, { status: 204 });
  // The callback is a notification only. Verify status over the authenticated Exotel API.
  const result = await smsStatus(config, job, transport);
  if (result) await rpc('result', { id, ...result });
  return new Response(null, { status: result ? 204 : 503 });
}
