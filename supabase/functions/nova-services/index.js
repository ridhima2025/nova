const env = key => Deno.env.get(key);
const base = env('SUPABASE_URL');
const secret = env('SUPABASE_SERVICE_ROLE_KEY');
const publishable = env('SUPABASE_ANON_KEY');
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const response = (body, status = 200) => Response.json(body, { status, headers: cors });
const uuid = value => typeof value === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value);
const fetchTimed = (url, init) => fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(7000) });
const fail = (code, status) => response({ code }, status);

async function deleteAccount(actor, input) {
  if (input.confirm !== 'DELETE') return fail('confirmation_required', 400);
  const deleted = await fetchTimed(base + '/auth/v1/admin/users/' + actor, {
    method: 'DELETE', headers: { apikey: secret, Authorization: 'Bearer ' + secret },
  });
  // Supabase can reject deletion while the account owns Storage objects.
  return deleted.ok ? response({ deleted: true }) : fail('account_delete_failed', 409);
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (request.method !== 'POST') return fail('method_not_allowed', 405);
  if (!base || !secret || !publishable) return fail('service_unconfigured', 503);
  const auth = request.headers.get('Authorization') ?? '';
  if (!/^Bearer \S+$/.test(auth)) return fail('sign_in_required', 401);
  try {
    const session = await fetchTimed(base + '/auth/v1/user', { headers: { apikey: publishable, Authorization: auth } });
    if (!session.ok) return fail('sign_in_required', 401);
    const actor = (await session.json()).id;
    if (!uuid(actor)) return fail('sign_in_required', 401);
    const reader = request.body?.getReader();
    if (!reader) return fail('invalid_request', 400);
    const decoder = new TextDecoder();
    let size = 0, raw = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 4096) { await reader.cancel(); return fail('invalid_request', 400); }
      raw += decoder.decode(value, { stream: true });
    }
    let input;
    try { input = JSON.parse(raw + decoder.decode()); } catch { return fail('invalid_request', 400); }
    if (input?.action === 'delete-account') return await deleteAccount(actor, input);
    return fail('invalid_request', 400);
  } catch { return fail('service_unavailable', 503); }
});
