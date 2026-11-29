/// <reference lib="deno.ns" />
import { agentAvailable, callRpc, exotelConfig, submitExotel } from '../_shared/exotel.ts';
import { murfRequest, wavInfo } from './murf.ts';

const url = Deno.env.get('SUPABASE_URL');
const anon = Deno.env.get('SUPABASE_ANON_KEY');
const role = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const key = Deno.env.get('MURF_API_KEY');
const users = new Set((Deno.env.get('NOVA_VOICE_DEMO_USERS') ?? '').split(',').map(item => item.trim()).filter(Boolean));
const speech = !!key && Deno.env.get('NOVA_MURF_FREE_TRIAL_CONFIRMED') === 'true';
const recognition = speech && Deno.env.get('NOVA_MURF_FREE_STT_CONFIRMED') === 'true';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Cache-Control': 'no-store' };
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: cors });
const fail = (code: string, status: number) => reply({ code }, status);

async function bounded(body: ReadableStream<Uint8Array> | null, limit: number) {
  if (!body) throw new Error('Empty body');
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) { await reader.cancel(); throw new Error('Size limit'); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return bytes;
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (request.method !== 'POST') return fail('method_not_allowed', 405);
  if (!url || !anon || !role) return fail('service_unconfigured', 503);
  const authorization = request.headers.get('Authorization') ?? '';
  if (!/^Bearer \S+$/.test(authorization)) return fail('sign_in_required', 401);
  const options = { redirect: 'error' as const, signal: AbortSignal.timeout(5000) };
  try {
    const user = await fetch(url + '/auth/v1/user', { ...options, headers: { apikey: anon, Authorization: authorization } });
    if (!user.ok) return fail('sign_in_required', 401);
    const actor = (await user.json()).id;
    if (!users.has(actor)) return fail('voice_not_enabled', 403);
    let input;
    try { input = JSON.parse(new TextDecoder().decode(await bounded(request.body, 1_025_000))); }
    catch { return fail('invalid_voice_request', 400); }
    if (input?.action === 'test-call-status') {
      if (Deno.env.get('NOVA_EXOTEL_TEST_ENABLED') !== 'true') return reply({ enabled: false, reason: 'test_disabled' });
      if (Deno.env.get('NOVA_EXOTEL_NO_CHARGE_CONFIRMED') !== 'true') return reply({ enabled: false, reason: 'cost_unconfirmed' });
      const config = exotelConfig();
      if (!config) return reply({ enabled: false, reason: 'carrier_unconfigured' });
      if (!await agentAvailable(config)) return reply({ enabled: false, reason: 'bridge_unavailable' });
      return reply({ enabled: true });
    }
    if (input?.action === 'test-call') {
      if (input.consent !== true || Deno.env.get('NOVA_EXOTEL_TEST_ENABLED') !== 'true') return fail('call_disabled', 403);
      const config = exotelConfig();
      if (!config || !await agentAvailable(config)) return fail('call_service_unavailable', 503);
      const job = await callRpc<Parameters<typeof submitExotel>[1] | null>('test', { userId: actor });
      if (!job) return fail('call_number_or_limit', 409);
      return reply(await submitExotel(config, job));
    }
    if (input?.action === 'status') return reply({
      speech, recognition,
      ...(!key ? { speechReason: 'key_missing' } : !speech ? { speechReason: 'entitlement_unconfirmed' } : {}),
      ...(speech && !recognition ? { recognitionReason: 'entitlement_unconfirmed' } : {}),
    });
    const kind = input?.action;
    if (input?.consent !== true || (kind !== 'speech' && kind !== 'recognition') ||
        !['en','hi','mixed'].includes(input.language)) return fail('invalid_voice_request', 400);
    if (!key || (kind === 'speech' ? !speech : !recognition)) return fail('voice_not_enabled', 403);
    let content: string | Uint8Array;
    let units: number;
    if (kind === 'speech') {
      content = typeof input.text === 'string' ? input.text.trim() : '';
      if (!content || content.length > 350) return fail('invalid_voice_request', 400);
      units = content.length;
    } else {
      if (typeof input.audio !== 'string') return fail('invalid_voice_request', 400);
      try { content = Uint8Array.from(atob(input.audio), c => c.charCodeAt(0)); }
      catch { return fail('invalid_voice_request', 400); }
      const info = wavInfo(content);
      if (!info) return fail('invalid_voice_request', 400);
      units = info.seconds;
    }
    const quota = await fetch(url + '/rest/v1/rpc/nova_claim_voice', {
      ...options, method: 'POST', headers: { apikey: role, Authorization: 'Bearer ' + role, 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel: kind, units }),
    });
    if (!quota.ok) return fail('voice_unavailable', 503);
    if (await quota.json() !== true) return fail('voice_budget_exhausted', 429);
    const output = await murfRequest(kind, content, input.language, key);
    if (!output.ok) return fail('voice_provider_unavailable', 502);
    const bytes = await bounded(output.body, 700_000);
    if (kind === 'recognition') {
      const result = JSON.parse(new TextDecoder().decode(bytes));
      return typeof result.text === 'string' ? reply({ transcript: result.text.trim().slice(0, 500) }) : fail('voice_provider_unavailable', 502);
    }
    let binary = '';
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    if (bytes.length < 32) return fail('voice_provider_unavailable', 502);
    return reply({ audio: btoa(binary) });
  } catch { return fail('voice_unavailable', 503); }
});
