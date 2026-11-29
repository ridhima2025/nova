/// <reference lib="deno.ns" />

import { exotelConfig, runExotel } from '../_shared/exotel.ts';
import { runSms, smsConfig } from '../_shared/exotel-sms.ts';
import { expoPush, type PushJob } from './push.ts';

const url = Deno.env.get('SUPABASE_URL');
const role = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const secret = Deno.env.get('NOVA_CRON_SECRET');
const expoToken = Deno.env.get('NOVA_EXPO_ACCESS_TOKEN');
const encoder = new TextEncoder();

async function authorized(value: string) {
  if (!secret || value.length > 256) return false;
  const digest = async (text: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
  const [supplied, expected] = await Promise.all([digest(value), digest(secret)]);
  return supplied.reduce((diff, byte, i) => diff | (byte ^ expected[i]), 0) === 0;
}

async function rpc<T>(action: string, payload = {}) {
  const response = await fetch(url + '/rest/v1/rpc/nova_emergency_worker', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
    headers: { apikey: role!, Authorization: 'Bearer ' + role, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, payload }),
  });
  if (!response.ok) throw new Error('Database worker failed');
  return await response.json() as T;
}

Deno.serve(async request => {
  if (request.method !== 'POST') return new Response(null, { status: 405 });
  if (!url || !role || !expoToken || !secret) return new Response(null, { status: 503 });
  if (!await authorized(request.headers.get('x-nova-cron') ?? '')) return new Response(null, { status: 401 });
  try {
    const work = await rpc<{ send: PushJob[]; receipts: { id: number; provider_id: string }[] }>('claim');
    const result = await expoPush(work, expoToken);
    // Keep database concurrency low and save each independent outcome.
    for (let start = 0; start < result.length; start += 10) {
      await Promise.all(result.slice(start, start + 10).map(outcome => rpc('result', outcome)));
    }
    let callWorker = 'disabled';
    let smsWorker = 'disabled';
    const owners = (Deno.env.get('NOVA_VOICE_DEMO_USERS') ?? '').split(',').map(value => value.trim()).filter(Boolean);
    const automatic = Deno.env.get('NOVA_EXOTEL_AUTOMATIC_ENABLED') === 'true';
    if (Deno.env.get('NOVA_EXOTEL_TEST_ENABLED') === 'true' || Deno.env.get('NOVA_EXOTEL_AUTOMATIC_ENABLED') === 'true') {
      try {
        const config = exotelConfig();
        if (config) {
          await runExotel(config, owners, automatic);
          callWorker = 'checked';
        } else callWorker = 'unconfigured';
      } catch { callWorker = 'error'; }
    }
    try {
      const config = smsConfig();
      if (config) {
        await runSms(config, automatic ? owners : []);
        smsWorker = 'checked';
      }
    } catch { smsWorker = 'error'; }
    return Response.json({ callWorker, smsWorker, attempted: work.send.length, checked: work.receipts.length });
  } catch {
    return Response.json({ error: 'Escalation worker could not finish' }, { status: 503 });
  }
});
