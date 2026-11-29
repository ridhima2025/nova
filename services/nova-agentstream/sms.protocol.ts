import assert from 'node:assert/strict';
import { receiveSmsCallback, smsConfig, smsStatus, submitSms } from '../../supabase/functions/_shared/exotel-sms.ts';

const settings: Record<string, string> = {
  NOVA_EXOTEL_SMS_ENABLED: 'true', NOVA_EXOTEL_SMS_NO_CHARGE_CONFIRMED: 'true',
  EXOTEL_ACCOUNT_SID: 'test-account', EXOTEL_API_KEY: 'fixture', EXOTEL_API_TOKEN: 'fixture',
  EXOTEL_SMS_SENDER_ID: 'NOVAAA', EXOTEL_SMS_DLT_ENTITY_ID: '12345678901', EXOTEL_SMS_DLT_TEMPLATE_ID: '22345678901',
  EXOTEL_SMS_APPROVED_BODY: 'NOVA could not verify a journey arrival. Open NOVA for details.',
  SUPABASE_URL: 'https://nova.example',
};
const config = smsConfig(name => settings[name])!;
const id = '11111111-1111-1111-1111-111111111111';
const job = { id, phone: '+919876543211', capability: id + id };
const pending = { ...job, provider_id: 'sms-1' };

Deno.test('SMS configuration fails closed without a cost confirmation or DLT template', () => {
  assert.equal(smsConfig(name => name === 'NOVA_EXOTEL_SMS_NO_CHARGE_CONFIRMED' ? 'false' : settings[name]), undefined);
  assert.equal(smsConfig(name => name === 'EXOTEL_SMS_DLT_TEMPLATE_ID' ? undefined : settings[name]), undefined);
});

Deno.test('submission uses the approved body verbatim and returns accepted only', async () => {
  const transport: typeof fetch = (_input, init) => {
    const form = init!.body as URLSearchParams;
    assert.equal(form.get('Body'), settings.EXOTEL_SMS_APPROVED_BODY);
    assert.equal(form.get('DltTemplateId'), settings.EXOTEL_SMS_DLT_TEMPLATE_ID);
    assert.equal(form.get('CustomField'), id);
    assert.equal(new URL(form.get('StatusCallback')!).searchParams.get('token'), job.capability);
    return Promise.resolve(Response.json({ SMSMessage: {
      Sid: 'sms-1', AccountSid: config.sid, To: job.phone, Status: 'sent', DetailedStatus: 'DELIVERED_TO_HANDSET',
    } }));
  };
  assert.equal((await submitSms(config, job, transport)).status, 'accepted');
});

Deno.test('only rate limits are retryable, and invalid recipients never reach Exotel', async () => {
  let hits = 0;
  const reply = (status: number): typeof fetch => () => {
    hits++;
    return Promise.resolve(new Response(null, { status }));
  };
  assert.equal((await submitSms(config, { ...job, phone: '+12025550100' }, reply(200))).status, 'failed');
  assert.equal(hits, 0);
  for (const [code, state] of [[429, 'rate_limited'], [400, 'failed'], [503, 'unknown']] as const) {
    assert.equal((await submitSms(config, job, reply(code))).status, state);
  }
  assert.equal((await submitSms(config, job, () => Promise.reject(new Error('timeout')))).status, 'unknown');
});

Deno.test('delivery requires authenticated details confirming handset delivery', async () => {
  const response = (status: string, detailed?: string, phone = job.phone): typeof fetch => (_input) =>
    Promise.resolve(Response.json({ SMSMessage: {
      Sid: 'sms-1', AccountSid: config.sid, To: phone, Status: status, DetailedStatus: detailed,
    } }));
  assert.equal((await smsStatus(config, pending, response('sent')))?.status, 'accepted');
  assert.equal((await smsStatus(config, pending, response('sent', 'DELIVERED_TO_HANDSET')))?.status, 'delivered');
  assert.equal((await smsStatus(config, pending, response('failed-dnd')))?.status, 'failed');
  assert.equal(await smsStatus(config, pending, response('sent', 'DELIVERED_TO_HANDSET', '+919876543212')), undefined);
});

Deno.test('webhook requires a bound capability and ignores the submitted delivery status', async () => {
  const records: unknown[] = [];
  let lookups = 0;
  const rpc = <T>(action: string, payload?: Record<string, unknown>): Promise<T> => {
    if (action === 'callback') return Promise.resolve((payload?.capability === job.capability ? pending : null) as T);
    records.push(payload);
    return Promise.resolve(true as T);
  };
  const transport: typeof fetch = () => {
    lookups++;
    return Promise.resolve(Response.json({ SMSMessage: {
      Sid: pending.provider_id, AccountSid: config.sid, To: job.phone, Status: 'failed',
    } }));
  };
  const request = (token: string) => new Request(`https://nova.example/status?id=${id}&token=${token}`, {
    method: 'POST', body: new URLSearchParams({ SmsSid: pending.provider_id, CustomField: id, Status: 'sent' }),
  });
  assert.equal((await receiveSmsCallback(request('22222222-2222-2222-2222-222222222222' + id), config, rpc, transport)).status, 204);
  assert.equal(lookups, 0);
  assert.equal((await receiveSmsCallback(request(job.capability), config, rpc, transport)).status, 204);
  assert.deepEqual(records, [{ id, providerId: pending.provider_id, status: 'failed', detail: undefined }]);
});
