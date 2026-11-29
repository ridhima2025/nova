/// <reference lib="deno.ns" />
import { callRpc, contactCallAllowed } from '../../supabase/functions/_shared/exotel.ts';
import { murfRequest } from '../../supabase/functions/nova-voice/murf.ts';
import { attachSession } from './session.ts';

const key = Deno.env.get('MURF_API_KEY');
const account = Deno.env.get('EXOTEL_ACCOUNT_SID');
const ready = !!(key && account && Deno.env.get('SUPABASE_URL') && Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')) &&
  Deno.env.get('NOVA_MURF_FREE_TRIAL_CONFIRMED') === 'true' && Deno.env.get('NOVA_MURF_FREE_STT_CONFIRMED') === 'true';
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function reserve(channel: string, units: number, signal: AbortSignal) {
  const url = Deno.env.get('SUPABASE_URL');
  const role = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const reply = await fetch(url + '/rest/v1/rpc/nova_claim_voice', { method: 'POST', redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]),
    headers: { apikey: role!, Authorization: 'Bearer ' + role, 'Content-Type': 'application/json' },
    body: JSON.stringify({ channel, units }) });
  return reply.ok && await reply.json() === true;
}

Deno.serve({ hostname: Deno.env.get('HOST') ?? '127.0.0.1', port: Number(Deno.env.get('PORT') ?? 8080) }, async request => {
  const url = new URL(request.url);
  if (url.pathname === '/health') return ready ? Response.json({ agent: 'nova-exotel-v1' }) : new Response(null, { status: 503 });
  if (!ready || url.pathname !== '/media' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
    return new Response(null, { status: 404 });
  }
  const id = url.searchParams.get('attempt') ?? '';
  const capability = url.searchParams.get('token') ?? '';
  if (!uuid.test(id) || capability.length !== 72 || !uuid.test(capability.slice(0,36)) || !uuid.test(capability.slice(36))) {
    return new Response(null, { status: 403 });
  }
  try {
    if (!await callRpc('preflight', { id, capability })) return new Response(null, { status: 403 });
    const { socket, response } = Deno.upgradeWebSocket(request);
    const identity = { id, capability };
    attachSession(socket, {
      account: account!,
      contactAllowed: signal => contactCallAllowed(id, signal),
      async authorize(providerId, signal) {
        // Exotel may establish WSS before the Connect response reaches the database.
        for (let attempt = 0; attempt < 5; attempt++) {
          signal.throwIfAborted();
          const job = await callRpc<{ purpose: 'owner' | 'contact' | 'test' } | null>(
            'stream', { ...identity, providerId }, signal);
          if (job) return job.purpose;
          if (attempt < 4) await new Promise(resolve => setTimeout(resolve, 400));
        }
        return null;
      },
      async speech(text, signal, language) {
        if (!await reserve('speech', text.length, signal)) throw new Error('Speech quota unavailable');
        const audio = await murfRequest('speech', text, language === 'mixed' ? 'hi' : language, key!, fetch, true, signal);
        if (!audio.ok || !audio.body) throw new Error('Speech provider unavailable');
        return audio.body;
      },
      async recognize(wav, seconds, signal) {
        if (!await reserve('recognition', seconds, signal)) throw new Error('Recognition quota unavailable');
        const result = await murfRequest('recognition', wav, 'mixed', key!, fetch, true, signal);
        if (!result.ok) throw new Error('Recognition provider unavailable');
        const transcript = await result.json();
        if (typeof transcript.text !== 'string') throw new Error('Invalid recognition response');
        return transcript.text.slice(0, 500);
      },
      async outcome(value) {
        if (await callRpc('outcome', { ...identity, outcome: value }) !== true) throw new Error('Outcome was not saved');
      },
    });
    return response;
  } catch { return new Response(null, { status: 503 }); }
});
