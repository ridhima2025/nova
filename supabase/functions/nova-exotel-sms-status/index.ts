/// <reference lib="deno.ns" />
import { receiveSmsCallback, smsConfig } from '../_shared/exotel-sms.ts';

Deno.serve(async request => {
  if (request.method !== 'POST') return new Response(null, { status: 405 });
  try {
    const config = smsConfig();
    return config ? await receiveSmsCallback(request, config) : new Response(null, { status: 404 });
  } catch {
    return new Response(null, { status: 503 });
  }
});
