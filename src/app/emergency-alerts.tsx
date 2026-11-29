import { useRouter, useLocalSearchParams } from 'expo-router';
import { useEffect, useEffectEvent, useState } from 'react';
import { Linking } from 'react-native';
import { registerEmergencyPush } from '@/nova/cloud/push-device';
import { CloudError } from '@/nova/cloud/client';
import type { EmergencyAlert } from '@/nova/cloud/emergency';
import { mapSearch } from '@/nova/model';
import { useNova } from '@/nova/store';
import { Button, Card, Copy, Field, Heading, Notice, Row, Screen } from '@/nova/ui';

type Monitor = { journey_id: string; title: string; state: string; eta: string };
type Settings = { verifiedPhone: string | null; pairs: { id: string; owner: string; label: string; accepted: boolean }[] };

function requestError(error: unknown) {
  if (error instanceof CloudError && error.status > 0) {
    return error.message + ' (' + [`HTTP ${error.status}`, error.code, error.requestId].filter(Boolean).join(' · ') + ')';
  }
  return error instanceof Error ? error.message : 'Could not complete this request.';
}

export default function EmergencyAlerts() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { dataScope } = useNova();
  return <AlertOptions key={dataScope + ':' + id} id={id} />;
}

function CallControls({ verifiedPhone }: { verifiedPhone?: string | null }) {
  const { cloud } = useNova();
  const [demo, setDemo] = useState(false);
  const [consent, setConsent] = useState<boolean>();
  const [smsConsent, setSmsConsent] = useState<boolean>();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [calls, setCalls] = useState<Awaited<ReturnType<NonNullable<typeof cloud.emailClient>['myCalls']>>>([]);
  const [messages, setMessages] = useState<Awaited<ReturnType<NonNullable<typeof cloud.emailClient>['mySms']>>>([]);

  async function run(work: () => Promise<void>, action = 'Carrier settings') {
    if (busy) return;
    setBusy(true);
    setStatus('');
    try { await work(); }
    catch (error) { setStatus(action + ' — ' + requestError(error)); }
    finally { setBusy(false); }
  }

  const client = cloud.emailClient;
  if (!client) return null;
  return <Card>
    <Heading>Carrier callbacks</Heading>
    <Copy>Callbacks require a verified Indian mobile number. Opting in allows NOVA to call you for missed journeys or accepted contact alerts when automatic calls are enabled.</Copy>
    <Copy>Checking test-call availability does not send a text or place a call. Push and contact invites work separately.</Copy>
    <Row>
      <Button label="Check callback consent" disabled={busy} tone="quiet"
        onPress={() => run(async () => setConsent(await client.callConsent(null)))} />
      {consent !== undefined && <Button label={consent ? 'Withdraw callback consent' : 'Allow missed-journey calls'}
        disabled={busy} tone="quiet" onPress={() => run(async () => setConsent(await client.callConsent(!consent)))} />}
    </Row>
    {consent !== undefined && <Copy>{consent ? 'Callback consent is on.' : 'Callback consent is off.'}</Copy>}
    <Row>
      <Button label="Check TEST CALL availability" disabled={busy} tone="quiet" onPress={() => run(async () => {
        setDemo(false);
        setConfirm(false);
        const { enabled, reason } = await client.voice<{ enabled: boolean; reason?: string }>('test-call-status', {});
        setDemo(enabled === true && Boolean(verifiedPhone));
        setStatus(reason === 'test_disabled' ? 'Test calls are turned off on the server.' :
          reason === 'cost_unconfirmed' ? 'The server is waiting for Exotel cost confirmation.' :
          reason === 'carrier_unconfigured' ? 'The server is missing valid Exotel or AgentStream settings.' :
          reason === 'bridge_unavailable' ? 'The AgentStream media server is unreachable or not ready.' :
          enabled !== true ? 'TEST CALL is disabled or not configured on the server.' :
          verifiedPhone ? 'TEST CALL is available. No call was placed.' :
            'The server allows test calls. Verify your account phone before placing one.');
      }, 'Test-call availability')} />
      <Button label="Refresh call history" disabled={busy} tone="quiet" onPress={() => run(async () => setCalls(await client.myCalls()))} />
    </Row>
    {demo && verifiedPhone && (confirm ? <>
      <Copy>This requests a real Exotel call to your verified number. Provider charges may apply.</Copy>
      <Row>
        <Button label="Cancel test" disabled={busy} tone="quiet" onPress={() => setConfirm(false)} />
        <Button label="Confirm real test call" disabled={busy} onPress={() => run(async () => {
          setConfirm(false);
          const result = await client.voice<{ status: string }>('test-call', { consent: true });
          setStatus('Call request status: ' + result.status + '.');
          setCalls(await client.myCalls());
        })} />
      </Row>
    </> : <Button label="TEST CALL to my verified phone" disabled={busy} onPress={() => setConfirm(true)} />)}
    {!!status && <Notice>{status}</Notice>}
    {calls.map(call => <Copy key={call.id}>{call.purpose} · {call.status}{call.outcome ? ' · ' + call.outcome.replaceAll('_', ' ') : ''}
      {' · ' + new Date(call.requested_at).toLocaleString()}</Copy>)}
    <Heading>Carrier SMS</Heading>
    <Copy>Allow NOVA to text your paired contacts when your arrival remains unverified, and send you alerts for journeys you are paired with. Both people must opt in. Carrier messages direct recipients to NOVA for private details.</Copy>
    <Row>
      <Button label="Check SMS consent" disabled={busy} tone="quiet"
        onPress={() => run(async () => setSmsConsent(await client.smsConsent(null)))} />
      {smsConsent !== undefined && <Button label={smsConsent ? 'Withdraw SMS consent' : 'Allow missed-journey texts'}
        disabled={busy} tone="quiet" onPress={() => run(async () => setSmsConsent(await client.smsConsent(!smsConsent)))} />}
      <Button label="Refresh SMS history" disabled={busy} tone="quiet"
        onPress={() => run(async () => setMessages(await client.mySms()))} />
    </Row>
    {smsConsent !== undefined && <Copy>{smsConsent ? 'SMS consent is on.' : 'SMS consent is off.'}</Copy>}
    {messages.map(message => <Copy key={message.id}>SMS · {message.status.replaceAll('_', ' ')}
      {' · ' + new Date(message.requested_at).toLocaleString()}</Copy>)}
  </Card>;
}

function AlertOptions({ id }: { id?: string }) {
  const router = useRouter();
  const { cloud, data, update } = useNova();
  const [settings, setSettings] = useState<Settings>();
  const [alerts, setAlerts] = useState<EmergencyAlert[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [invite, setInvite] = useState('');
  const [code, setCode] = useState('');
  const [monitors, setMonitors] = useState<Monitor[]>([]);
  const [confirmStop, setConfirmStop] = useState('');
  const [phone, setPhone] = useState('');
  const [phoneCode, setPhoneCode] = useState('');
  const [phoneSent, setPhoneSent] = useState(false);
  const [showPhone, setShowPhone] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function refresh() {
    const [config, inbox, currentMonitors] = await Promise.all([
      cloud.emergency<Settings>('settings'),
      cloud.emergency<EmergencyAlert[]>(id ? 'detail' : 'inbox', id ? { id } : {}),
      id ? Promise.resolve([]) : cloud.emergency<Monitor[]>('monitors'),
    ]);
    setSettings(config);
    setAlerts(inbox);
    setMonitors(currentMonitors);
    setLoaded(true);
  }

  const load = useEffectEvent(() => {
    if (!cloud.userId) return;
    void refresh().catch(error => setMessage('Loading emergency alerts — ' + requestError(error)));
  });
  useEffect(() => {
    const initialRefresh = setTimeout(() => load(), 0);
    return () => clearTimeout(initialRefresh);
  }, [id, cloud.userId]);

  async function run(work: () => Promise<void>, success?: string) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try { await work(); if (success) setMessage(success); }
    catch (error) { setMessage(requestError(error)); }
    finally { setBusy(false); }
  }

  if (!cloud.userId) return <Screen title="Emergency alerts">
    <Copy>Sign in to view private alerts and manage contact consent. Local safety tools remain available.</Copy>
    <Button label="Sign in" onPress={() => router.push('/email-sign-in')} />
    <Button label="Open local SOS" tone="quiet" onPress={() => router.push('/sos')} />
  </Screen>;

  return <Screen title={id ? 'Private safety update' : 'Emergency alerts'}>
    {!!message && <Notice>{message}</Notice>}
    {id && <Button label="All emergency alerts" tone="quiet" onPress={() => router.replace('/emergency-alerts')} />}
    <Button label="Refresh alerts" tone="quiet" disabled={busy} onPress={() => run(refresh)} />
    {!loaded && !message && <Copy>Loading private alerts…</Copy>}
    {loaded && !alerts.length && <Copy>{id ? 'This update is unavailable to this account.' : 'No private alerts yet.'}</Copy>}
    {alerts.map(alert => <Card key={alert.id}>
      <Heading>{alert.resolved_at ? 'Resolved' : 'Missed arrival'} · {alert.title}</Heading>
      <Copy>{new Date(alert.missed_at).toLocaleString()}</Copy>
      {!!alert.message && <Copy>{alert.message}</Copy>}
      {alert.journey_id && <Copy>{alert.attempts ? Object.entries(alert.attempts).map(([state, count]) =>
        count + ' ' + (state === 'provider_accepted' ? 'accepted by push provider' : state.replaceAll('_', ' '))).join(' · ')
        : 'No registered device was queued for this alert.'} Device delivery is unverified.</Copy>}
      {alert.point ? <>
        <Copy>Last reported position · {new Date(alert.point.recordedAt).toLocaleString()}</Copy>
        <Copy>{alert.point.latitude}, {alert.point.longitude}</Copy>
        <Button label="Open last location in Maps" tone="quiet" onPress={() => run(async () => {
          await Linking.openURL(mapSearch(alert.point!.latitude + ',' + alert.point!.longitude));
        })} />
      </> : <Copy>No location was shared for this alert.</Copy>}
      {alert.journey_id && <Button label="Open local journey or SOS" tone="quiet" onPress={() => {
        if (data.journeys.some(item => item.id === alert.journey_id)) {
          router.push({ pathname: '/journey', params: { id: alert.journey_id! } });
        } else router.push('/sos');
      }} />}
    </Card>)}
    {!id && <>
      <Card><Heading>Push on this device</Heading>
        <Copy>{data.emergencyPushToken ? 'Registration saved on this device. Check OS notification settings if alerts stop.' :
          'Enable notifications to receive updates while NOVA is closed. The inbox is available without push.'}</Copy>
        <Row><Button label={data.emergencyPushToken ? 'Refresh push registration' : 'Enable emergency push'} disabled={busy}
          onPress={() => run(async () => {
            const token = await registerEmergencyPush();
            await cloud.emergency('device', { token });
            if (data.emergencyPushToken && data.emergencyPushToken !== token) {
              await cloud.emergency('remove-device', { token: data.emergencyPushToken });
            }
            if (!await update(current => ({ ...current, emergencyPushToken: token }))) {
              await cloud.emergency('remove-device', { token });
              throw new Error('Device registration could not be saved.');
            }
          }, 'Push registered. Delivery depends on the OS and provider.')} />
          {data.emergencyPushToken && <Button label="Disable push on this device" tone="quiet" disabled={busy}
            onPress={() => run(async () => {
              await cloud.emergency('remove-device', { token: data.emergencyPushToken });
              await update(current => ({ ...current, emergencyPushToken: undefined }));
            }, 'Push registration removed.')} />}</Row>
      </Card>
      {monitors.length > 0 && <Card><Heading>Server-monitored journeys</Heading>
        {monitors.map(item => <Row key={item.journey_id}><Copy>{item.title} · {item.state} · {new Date(item.eta).toLocaleString()}</Copy>
          {confirmStop === item.journey_id ? <>
            <Button label="Keep monitoring" tone="quiet" onPress={() => setConfirmStop('')} />
            <Button label="Confirm stop on server" tone="danger" disabled={busy} onPress={() => run(async () => {
              await cloud.emergency('stop', { id: item.journey_id });
              if (data.journeys.some(journey => journey.id === item.journey_id && journey.cloudMonitor)) {
                await update(current => ({ ...current, journeys: current.journeys.map(journey =>
                  journey.id === item.journey_id && journey.cloudMonitor
                    ? { ...journey, cloudMonitor: { ...journey.cloudMonitor, disabled: true } } : journey) }));
              }
              setConfirmStop('');
              await refresh();
            }, 'Server monitoring stopped. Local reminders are separate.')} />
          </> : <Button label={'Stop cloud monitoring for ' + item.title} tone="quiet"
            onPress={() => setConfirmStop(item.journey_id)} />}
        </Row>)}
      </Card>}
      <CallControls verifiedPhone={settings?.verifiedPhone} />
      <Card><Heading>Contact consent</Heading>
        <Copy>{settings?.verifiedPhone ? 'Verified account phone: ' + settings.verifiedPhone :
          'This account has no verified phone. Push pairing works with an invite code. Profile phone numbers are not verified.'}</Copy>
        <Button label={showPhone ? 'Hide phone verification' : 'Verify an account phone (optional)'} tone="quiet"
          onPress={() => setShowPhone(!showPhone)} />
        {showPhone && <>
          <Copy>Phone verification needs an SMS provider configured in Supabase and may incur charges. Push and invite codes do not require it.</Copy>
          <Field label="Phone with country code" value={phone} onChangeText={value => { setPhone(value); setPhoneSent(false); }} keyboardType="phone-pad" />
          <Button label="Request verification SMS" tone="quiet" disabled={busy || !phone.trim()} onPress={() => run(async () => {
            if (!cloud.emailClient) throw new Error('Sign in first.');
            try {
              await cloud.emailClient.sendEmergencyPhoneCode(phone);
            } catch (error) {
              throw new Error('Account phone verification — ' + requestError(error));
            }
            setPhoneSent(true);
          }, 'Verification SMS requested.')} />
          {phoneSent && <>
            <Field label="Six-digit verification code" value={phoneCode} onChangeText={setPhoneCode} keyboardType="number-pad" maxLength={6} />
            <Button label="Verify phone" disabled={busy || !/^\d{6}$/.test(phoneCode)} onPress={() => run(async () => {
              if (!cloud.emailClient) throw new Error('Sign in first.');
              await cloud.emailClient.verifyEmergencyPhone(phone, phoneCode);
              setPhoneCode('');
              setPhoneSent(false);
              await refresh();
            }, 'Account phone verified.')} />
          </>}
        </>}
        <Copy>Share an invite code privately with a trusted contact. They must sign in, accept it, and enable push on their device. Creating a new code replaces any earlier acceptance for that contact.</Copy>
        {data.contacts.map(contact => {
          const accepted = settings?.pairs.find(pair => pair.id === contact.id && pair.owner === cloud.userId)?.accepted;
          return <Row key={contact.id}><Copy>{contact.name} · {accepted ? 'Accepted' : 'Not accepted'}</Copy>
            {accepted ? <Button label={'Remove pairing for ' + contact.name}
              tone="quiet" disabled={busy} onPress={() => run(async () => { await cloud.emergency('unpair', { id: contact.id }); await refresh(); })} /> :
              <Button label={'Create invite for ' + contact.name} tone="quiet" disabled={busy} onPress={() => run(async () => {
                setInvite(await cloud.emergency<string>('invite', { id: contact.id, label: contact.name.trim().slice(0, 80) }));
              })} />}</Row>;
        })}
        {!!invite && <Field label="One-time invite code · expires in 24 hours" value={invite} editable={false} selectTextOnFocus />}
        <Field label="Invite code you received" value={code} autoCapitalize="none" autoCorrect={false} onChangeText={setCode} />
        <Button label="Accept private journey alerts" disabled={busy || !/^[\da-f-]{36}$/i.test(code.trim())} onPress={() => run(async () => {
          await cloud.emergency('accept', { code: code.trim() });
          setCode('');
          await refresh();
        }, 'Consent saved. Enable push on this device if you want notifications.')} />
        {settings?.pairs.filter(pair => pair.owner !== cloud.userId).map(pair =>
          <Button key={pair.owner + pair.id} label={'Stop receiving alerts for invite ' + pair.label} disabled={busy} tone="quiet"
            onPress={() => run(async () => { await cloud.emergency('unpair', { owner: pair.owner, id: pair.id }); await refresh(); })} />)}
      </Card>
    </>}
  </Screen>;
}
