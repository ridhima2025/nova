const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const pgModule = process.env.NOVA_PGLITE_MODULE;

test('escalation migration enforces consent, deadlines, recovery and token isolation', { skip: !pgModule }, async () => {
  const { PGlite } = require(pgModule);
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create table auth.users(id uuid primary key,phone text,phone_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
  `);
  await db.exec(fs.readFileSync(path.resolve(__dirname, '../supabase/migrations/202611280005_nova_escalation.sql'), 'utf8'));
  await db.exec(fs.readFileSync(path.resolve(__dirname, '../supabase/migrations/202611280006_nova_voice.sql'), 'utf8'));
  const ids = ['11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222',
    '33333333-3333-3333-3333-333333333333','44444444-4444-4444-4444-444444444444'];
  for (const id of ids) await db.query('insert into auth.users values ($1,null,null)', [id]);
  const [owner, first, second, outsider] = ids;
  async function actor(id, action, payload = {}) {
    await db.exec('set role authenticated');
    try {
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
      return (await db.query('select public.nova_emergency($1,$2) as value', [action, JSON.stringify(payload)])).rows[0].value;
    } finally { await db.exec('reset role'); }
  }
  async function worker(action = 'claim', payload = {}) {
    await db.exec('set role service_role');
    try {
      return (await db.query('select public.nova_emergency_worker($1,$2) as value', [action, JSON.stringify(payload)])).rows[0].value;
    } finally { await db.exec('reset role'); }
  }
  await db.exec('set role authenticated');
  await assert.rejects(db.query("select public.nova_emergency_worker('claim')"), /permission denied/);
  await assert.rejects(db.query('select * from nova_alerts.devices'), /permission denied/);
  await db.exec('reset role');

  for (const [index,user] of ids.entries()) await actor(user, 'device', { token: 'ExpoPushToken[fixture_' + index + ']' });
  await assert.rejects(actor(outsider,'device',{ token: 'ExpoPushToken[fixture_0]' }), /already paired/);
  await actor(outsider,'remove-device',{ token: 'ExpoPushToken[fixture_0]' });
  const recipients = [{ id: 'a', phone: '+919876543210' }, { id: 'b', phone: '+919876543211' }, { id: 'c', phone: '+919876543212' }];
  const unique = await actor(owner, 'invite', { id: 'a', label: 'Trusted A' });
  await actor(first, 'accept', { code: unique });
  await assert.rejects(actor(outsider, 'accept', { code: unique }), /invalid or expired/);
  await actor(second, 'accept', { code: await actor(owner, 'invite', { id: 'b', label: 'Trusted B' }) });
  await actor(owner, 'invite', { id: 'c', label: 'Unaccepted' });
  const setup = { id: 'journey', title: 'Station', timezone: 'Asia/Kolkata', eta: new Date(Date.now() + 180000).toISOString(),
    grace: 5, revision: 1, state: 'active', message: 'Check in with me', recipients,
    shareLocation: true, point: { latitude: 20, longitude: 70, recordedAt: new Date().toISOString() } };
  assert.equal((await actor(owner, 'save', setup)).state, 'active');
  assert.equal((await actor(owner, 'status', { id: setup.id })).workerActive, false);
  assert.equal(await actor(outsider, 'status', { id: setup.id }), null);
  assert.deepEqual((await worker()).send, []);
  assert.equal((await actor(owner, 'status', { id: setup.id })).workerActive, true);
  assert.equal((await actor(owner, 'save', { ...setup, revision: 2, state: 'paused' })).state, 'paused');
  assert.deepEqual((await worker()).send, []);
  assert.equal((await actor(owner, 'save', { ...setup, revision: 3 })).state, 'active');
  await db.exec("update nova_alerts.monitors set eta=now()-interval '4 minutes'");
  assert.deepEqual((await worker()).send, []);
  await db.exec("update nova_alerts.monitors set eta=now()-interval '6 minutes'");
  const pending = (await worker()).send;
  assert.equal(pending.length, 3);
  assert.deepEqual((await worker()).send, []);
  const id = pending[0].event_id;
  assert.deepEqual(await actor(outsider, 'detail', { id }), []);
  assert.equal((await actor(first, 'detail', { id }))[0].point.latitude, 20);
  const turn = '55555555-5555-5555-5555-555555555555';
  const record = async (who, outcome, turnId = turn) => {
    await db.exec('set role authenticated');
    try {
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [who]);
      return (await db.query('select public.nova_record_voice_check($1,$2,$3) as value',
        [setup.id, turnId, outcome])).rows[0].value;
    } finally { await db.exec('reset role'); }
  };
  assert.equal(await record(first, 'safe_confirmed'), false);
  assert.equal(await record(owner, 'safe_candidate'), true);
  assert.equal(await record(owner, 'safe_confirmed'), false);
  const { randomUUID } = require('node:crypto');
  for (let i = 0; i < 11; i++) assert.equal(await record(owner, 'unverified', randomUUID()), true);
  for (let i = 0; i < 3; i++) {
    assert.equal(await record(owner, 'unverified', randomUUID()), false);
  }
  assert.equal((await db.query('select count(*) from nova_alerts.voice_checks where event_id=$1',[id])).rows[0].count, 12);
  const insertVoiceSlot = slot => db.query(
    "insert into nova_alerts.voice_checks(event_id,turn_id,entry_slot,outcome) values($1,gen_random_uuid(),$2,'unverified')", [id, slot]);
  await assert.rejects(insertVoiceSlot(12), { code: '23505' });
  await assert.rejects(insertVoiceSlot(13), { code: '23514' });
  assert.equal((await actor(owner, 'status', { id: setup.id })).state, 'missed');
  await actor(first, 'unpair', { owner, id: 'a' });
  assert.deepEqual(await actor(first, 'detail', { id }), []);
  const invalid = pending.find(row => row.token === 'ExpoPushToken[fixture_2]');
  await worker('result', { id: invalid.id, state: 'failed', error: 'DeviceNotRegistered' });
  assert.equal((await db.query("select count(*) from nova_alerts.devices where token='ExpoPushToken[fixture_2]'")).rows[0].count, 0);
  await db.exec("update nova_alerts.push set attempted_at=now()-interval '6 minutes' where state='dispatching'");
  assert.deepEqual((await worker()).send, []);
  assert.equal((await db.query("select count(*) from nova_alerts.push where state='unknown'")).rows[0].count, 2);
  assert.equal((await actor(owner,'save',{ ...setup, revision: 4, state: 'completed' })).state, 'completed');
  assert.ok((await actor(owner, 'status', { id: setup.id })).confirmedAt);
  assert.equal((await worker()).send.filter(row => row.kind === 'resolved').length, 1);

  assert.equal((await actor(owner, 'save', { ...setup, id: 'cancel-test' })).state, 'active');
  assert.equal((await actor(owner, 'save', { ...setup, id: 'cancel-test', revision: 2, state: 'cancelled' })).state, 'cancelled');
  await db.exec("update nova_alerts.monitors set eta=now()-interval '1 hour' where journey_id='cancel-test'");
  assert.deepEqual((await worker()).send, []);
  await db.query(`insert into nova_alerts.monitors(owner_id,journey_id,creation_slot,revision,eta,grace,timezone,state,title,message,recipients)
    select $1,'historical-'||n,n,1,now(),5,'UTC','cancelled','History','','[]'::jsonb from generate_series(3,999) n`, [owner]);
  const last = { ...setup, id: 'last-slot' };
  assert.equal((await actor(owner, 'save', last)).state, 'active');
  assert.equal((await actor(owner, 'save', last)).revision, 1);
  assert.equal((await actor(owner, 'save', { ...last, revision: 2, state: 'cancelled' })).state, 'cancelled');
  for (let i = 0; i < 3; i++) {
    await assert.rejects(actor(owner, 'save', { ...setup, id: 'fresh-' + i }), /Account monitor creation limit reached/);
  }
  assert.equal((await db.query('select count(*) from nova_alerts.monitors where owner_id=$1',[owner])).rows[0].count, 1000);
  const insertMonitorSlot = slot => db.query(`insert into nova_alerts.monitors
    (owner_id,journey_id,creation_slot,revision,eta,grace,timezone,state,title,message,recipients)
    values($1,'direct-attempt',$2,1,now(),5,'UTC','cancelled','History','','[]')`, [owner, slot]);
  await assert.rejects(insertMonitorSlot(1000), { code: '23505' });
  await assert.rejects(insertMonitorSlot(1001), { code: '23514' });
  assert.equal((await actor(first, 'save', last)).state, 'active');
  await db.exec('set role authenticated');
  await assert.rejects(db.query("select public.nova_claim_voice('speech',1)"), /permission denied/);
  await db.exec('set role service_role');
  for (const [channel, units, allowed] of [['speech',2499,true],['speech',2,false],['recognition',90,true],['recognition',1,false]]) {
    assert.equal((await db.query('select public.nova_claim_voice($1,$2) as value',[channel,units])).rows[0].value, allowed);
  }
  await db.exec('reset role');
  await db.close();
});

// Pass a socket directory for a disposable local PostgreSQL cluster and an installed pg module.
const pgSocket = process.env.NOVA_LOCAL_PG_SOCKET;
const nativePgModule = process.env.NOVA_LOCAL_PG_MODULE;
test('independent PostgreSQL sessions cannot both consume the last monitor or voice slot',
  { skip: !pgSocket || !nativePgModule }, async () => {
    assert.ok(path.isAbsolute(pgSocket), 'Use a local Unix socket, never a hosted database');
    const { randomUUID } = require('node:crypto');
    const { Client } = require(nativePgModule);
    const name = 'nova_limit_test_' + randomUUID().replaceAll('-', '');
    const options = { host: pgSocket, port: Number(process.env.NOVA_LOCAL_PG_PORT ?? 5432),
      user: process.env.NOVA_LOCAL_PG_USER ?? 'postgres', statement_timeout: 10000 };
    const admin = new Client({ ...options, database: 'postgres' });
    const fixture = new Client({ ...options, database: name });
    const first = new Client({ ...options, database: name });
    const second = new Client({ ...options, database: name });
    const owner = '11111111-1111-1111-1111-111111111111';
    let created = false;
    let contender;
    await admin.connect();
    try {
      await admin.query('create database ' + name);
      created = true;
      await Promise.all([fixture.connect(), first.connect(), second.connect()]);
      await fixture.query(`
        do $$ begin
          if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
          if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
          if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role; end if;
        end $$;
        create schema auth;
        create table auth.users(id uuid primary key,phone text,phone_confirmed_at timestamptz);
        create function auth.uid() returns uuid language sql stable
          as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
      `);
      for (const migration of ['202611280005_nova_escalation.sql', '202611280006_nova_voice.sql']) {
        await fixture.query(fs.readFileSync(path.resolve(__dirname, '../supabase/migrations', migration), 'utf8'));
      }
      await fixture.query('insert into auth.users(id) values ($1)', [owner]);
      await fixture.query(`insert into nova_alerts.monitors(owner_id,journey_id,creation_slot,revision,eta,grace,timezone,state,title,message,recipients)
        select $1,'history-'||n,n,1,now(),5,'UTC','cancelled','History','','[]'::jsonb from generate_series(1,999) n`, [owner]);
      for (const client of [first, second]) {
        await client.query('set role authenticated');
        await client.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
      }

      const pid = (await second.query('select pg_backend_pid() as pid')).rows[0].pid;
      async function waitForContender() {
        for (let attempt = 0; attempt < 100; attempt++) {
          const row = (await fixture.query('select wait_event_type from pg_stat_activity where pid=$1', [pid])).rows[0];
          if (row?.wait_event_type === 'Lock') return;
          await new Promise(resolve => setTimeout(resolve, 20));
        }
        assert.fail('The competing session did not block on a database lock');
      }
      async function race(winner, loser, paramsForWinner, paramsForLoser) {
        await first.query('begin');
        const accepted = await first.query(winner, paramsForWinner);
        contender = second.query(loser, paramsForLoser).then(result => ({ result }), error => ({ error }));
        await waitForContender();
        await first.query('commit');
        return { accepted, rejected: await contender };
      }

      const save = "select public.nova_emergency('save',$1) as value";
      const base = { title: 'Journey', timezone: 'UTC', grace: 5, revision: 1, state: 'active', recipients: [],
        eta: new Date(Date.now() + 180000).toISOString() };
      const monitorRace = await race(save, save, [JSON.stringify({ ...base,id:'winner' })], [JSON.stringify({ ...base,id:'loser' })]);
      assert.equal(monitorRace.accepted.rows[0].value.state, 'active');
      assert.equal(monitorRace.rejected.error?.code, '54000');
      assert.equal(Number((await fixture.query('select count(*) from nova_alerts.monitors')).rows[0].count), 1000);

      await fixture.query("update nova_alerts.monitors set eta=now()-interval '1 hour' where journey_id='winner'; select public.nova_emergency_worker('claim');");
      await fixture.query(`insert into nova_alerts.voice_checks(event_id,turn_id,entry_slot,outcome)
        select e.id,gen_random_uuid(),n,'unverified' from nova_alerts.events e cross join generate_series(1,11) n`);
      const voice = "select public.nova_record_voice_check('winner',$1,'unverified') as value";
      const voiceRace = await race(voice, voice, [randomUUID()], [randomUUID()]);
      assert.equal(voiceRace.accepted.rows[0].value, true);
      assert.equal(voiceRace.rejected.result?.rows[0].value, false);
      assert.equal(Number((await fixture.query('select count(*) from nova_alerts.voice_checks')).rows[0].count), 12);
    } finally {
      await first.end();
      await contender;
      await Promise.all([second.end(), fixture.end()]);
      if (created) await admin.query('drop database ' + name);
      await admin.end();
    }
  });

test('Exotel SQL gates voice and SMS with verified consent, bounded retries, and duplicate prevention', { skip: !pgModule }, async () => {
  const { PGlite } = require(pgModule);
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth;
      create table auth.users(id uuid primary key,phone text,phone_confirmed_at timestamptz);
      create function auth.uid() returns uuid language sql stable
        as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
    `);
    for (const file of ['202611280005_nova_escalation.sql', '202611280006_nova_voice.sql', '202611280007_nova_exotel_calls.sql', '202611280008_nova_exotel_sms.sql']) {
      await db.exec(fs.readFileSync(path.resolve(__dirname, '../supabase/migrations', file), 'utf8'));
    }
    const owner = '11111111-1111-1111-1111-111111111111';
    const recipient = '22222222-2222-2222-2222-222222222222';
    await db.query('insert into auth.users values ($1,$2,now()),($3,$4,null)', [owner,'919876543210',recipient,'919876543211']);
    const call = async (action, payload = {}) =>
      (await db.query('select public.nova_call_worker($1,$2) as value',[action,JSON.stringify(payload)])).rows[0].value;
    const sms = async (action, payload = {}) =>
      (await db.query('select public.nova_sms_worker($1,$2) as value',[action,JSON.stringify(payload)])).rows[0].value;
    await db.exec('set role authenticated');
    await assert.rejects(call('next'), /permission denied/);
    await assert.rejects(sms('claim'), /permission denied/);
    await db.exec('reset role');
    assert.equal(await call('test', { userId: recipient }), null);
    const testCall = await call('test', { userId: owner, phone: '+919876543211' });
    assert.equal(testCall.phone, '+919876543210');
    assert.equal(await call('test', { userId: owner }), null);
    assert.equal(await call('preflight', testCall), false);
    assert.equal(await call('dispatch', testCall), true);
    assert.equal(await call('dispatch', testCall), false);
    assert.equal(await call('preflight', { ...testCall, capability: 'x'.repeat(72) }), null);
    await call('status', { id: testCall.id, providerId:'test-sid', status:'queued' });
    assert.equal(await call('stream', { ...testCall, providerId:'wrong-sid' }), null);
    assert.equal((await call('stream', { ...testCall, providerId:'test-sid' })).purpose, 'test');
    assert.equal(await call('stream', { ...testCall, providerId:'test-sid' }), null);

    await db.query('update auth.users set phone_confirmed_at=now() where id=$1', [recipient]);
    for (const [id, phone] of [[owner,'919876543210'],[recipient,'919876543211']]) {
      await db.query("insert into nova_alerts.call_consent values($1,$2,now()-interval '1 hour')", [id,phone]);
    }
    await db.query("insert into nova_alerts.pairings(owner_id,contact_id,label,recipient_id) values($1,'contact','Contact',$2)", [owner,recipient]);
    for (const [slot, journey] of [[1,'journey'],[2,'resolved']]) {
      await db.query(`insert into nova_alerts.monitors
        (owner_id,journey_id,creation_slot,revision,eta,grace,timezone,state,title,message,recipients)
        values($1,$2,$3,1,now()-interval '6 minutes',5,'UTC','active','Journey','',$4)`,
        [owner,journey,slot,JSON.stringify([{id:'contact',phone:'+919876543211'}])]);
    }
    await db.query("select public.nova_emergency_worker('claim')");
    await db.query("update nova_alerts.events set resolved_at=now() where journey_id='resolved'");
    assert.equal(await call('next', { owners: [recipient] }), null);
    const first = await call('next', { owners: [owner] });
    for (const [id, phone] of [[owner, '919876543210'], [recipient, '919876543211']]) {
      await db.query("insert into nova_alerts.sms_consent values($1,$2,now()-interval '1 hour')", [id, phone]);
    }
    assert.equal(await sms('claim', { owners: [owner] }), null);
    assert.equal(first.phone, '+919876543210');
    assert.equal(await call('next', { owners: [owner] }), null);
    await call('status', { id:first.id, providerId:'first', status:'no-answer' });
    assert.equal(await call('next', { owners: [owner] }), null);
    await db.query("update nova_alerts.call_attempts set updated_at=now()-interval '2 minutes' where id=$1", [first.id]);
    const retry = await call('next', { owners: [owner] });
    assert.equal(retry.phone, first.phone);
    await call('status', { id:retry.id, providerId:'retry', status:'busy' });
    const text = await sms('claim', { owners: [owner] });
    assert.equal(text.phone, '+919876543211');
    assert.equal(await sms('claim', { owners: [owner] }), null);
    assert.equal(await sms('dispatch', text), true);
    assert.equal(await sms('dispatch', text), false);
    await sms('result', { id:text.id, status:'rate_limited' });
    assert.equal(await sms('claim', { owners: [owner] }), null);
    await db.query("update nova_alerts.sms_attempts set updated_at=now()-interval '2 minutes' where id=$1", [text.id]);
    const textRetry = await sms('claim', { owners: [owner] });
    await db.query('delete from nova_alerts.sms_consent where user_id=$1', [recipient]);
    assert.equal(await sms('dispatch', textRetry), false);
    assert.equal(await sms('claim', { owners: [owner] }), null);
    const contact = await call('next', { owners: [owner] });
    assert.equal(contact.phone, '+919876543211');
    assert.equal(await call('next', { owners: [owner] }), null);
    await db.query('delete from nova_alerts.call_consent where user_id=$1', [recipient]);
    assert.equal(await call('dispatch', contact), false);
    await db.query(`insert into nova_alerts.monitors
      (owner_id,journey_id,creation_slot,revision,eta,grace,timezone,state,title,message,recipients)
      values($1,'safe',3,1,now()-interval '6 minutes',5,'UTC','active','Journey','',$2)`,
      [owner,JSON.stringify([{id:'contact',phone:'+919876543211'}])]);
    await db.query("select public.nova_emergency_worker('claim')");
    const safe = await call('next', { owners: [owner] });
    assert.equal(await call('dispatch', safe), true);
    await call('status', { id:safe.id, providerId:'safe-sid', status:'in-progress' });
    assert.equal((await call('stream', { ...safe, providerId:'safe-sid' })).purpose, 'owner');
    await call('outcome', { ...safe, outcome:'reported_safe' });
    await call('status', { id:safe.id, providerId:'safe-sid', status:'completed' });
    await db.query("update nova_alerts.call_attempts set updated_at=now()-interval '1 minute' where id=$1",[safe.id]);
    assert.equal(await call('next', { owners: [owner] }), null);
    await db.exec('set role authenticated');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [recipient]);
    assert.deepEqual((await db.query('select public.nova_my_calls() as value')).rows[0].value, []);
    await db.exec('reset role');
  } finally { await db.close(); }
});
