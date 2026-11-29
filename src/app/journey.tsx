import { useRouter, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useEffect, useEffectEvent, useState } from 'react';
import { AppState, Linking, Platform, StyleSheet, Text, View } from 'react-native';
import { backgroundLocation, lastBackgroundPoint, startBackgroundLocation, stopBackgroundLocation, supportsBackgroundLocation } from '@/nova/background-location';
import { newCloudMonitor, type EmergencyMonitorStatus } from '@/nova/cloud/emergency';
import { currentLocation, enableReminders, lookupLocationAddress, watchLocation } from '@/nova/device';
import { endJourney, extendJourney, journeyStatus, latestJourneyPoint, mapSearch, nextCheckIn, pointLabel, recordCheckIn, setArrivalPaused, type Journey, type Point } from '@/nova/model';
import { allowExactArrivalAlerts } from '@/nova/notifications';
import { useClock, useJourneyReminderNotice } from '@/nova/reminders';
import { Icon, typeStyle } from '@/nova/design';
import { useNova } from '@/nova/store';
import { Button, Card, color, Copy, Field, Heading, Notice, Row, Screen } from '@/nova/ui';

export default function JourneyDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { dataScope } = useNova();
  return <JourneyDetails key={dataScope + ':' + id} id={id} />;
}

function JourneyDetails({ id }: { id: string }) {
  const router = useRouter();
  const { data, dataScope, update, cloud } = useNova();
  const journey = data.journeys.find(item => item.id === id);
  const now = useClock();
  const [confirm, setConfirm] = useState<'completed' | 'cancelled' | 'false-alarm'>();
  const [background, setBackground] = useState(false);
  const [backgroundConsent, setBackgroundConsent] = useState(false);
  const [backgroundBusy, setBackgroundBusy] = useState(false);
  const [tracking, setTracking] = useState(false);
  const [watching, setWatching] = useState(false);
  const [point, setPoint] = useState<Point>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [serverStatus, setServerStatus] = useState<EmergencyMonitorStatus | null>();
  const [cloudMessage, setCloudMessage] = useState(journey?.cloudMonitor?.message ?? '');
  const refreshMonitor = useEffectEvent(() => {
    void cloud.emergency<EmergencyMonitorStatus | null>('status', { id }).then(
      setServerStatus, () => setServerStatus(undefined));
  });
  const hasMonitor = !!journey?.cloudMonitor;
  useEffect(() => {
    if (!cloud.userId || !hasMonitor) return;
    void refreshMonitor();
    const timer = setInterval(() => { void refreshMonitor(); }, 10000);
    return () => clearInterval(timer);
  }, [cloud.userId, hasMonitor]);

  const shareTrackedPoint = useEffectEvent((point: Point) => {
    if (!journey?.cloudMonitor?.shareLocation || journey.cloudMonitor.disabled || journey.arrivalPaused) return;
    void update(current => ({ ...current, journeys: current.journeys.map(item => {
      const monitor = item.cloudMonitor;
      return item.id === id && item.status === 'active' && !item.arrivalPaused && monitor?.shareLocation && !monitor.disabled
        ? { ...item, cloudMonitor: { ...monitor, point: latestJourneyPoint(monitor.point, point) } } : item;
    }) }));
  });
  const focused = useIsFocused();
  const active = journey?.status === 'active';
  const status = journey && journeyStatus(journey, now);
  const reminderNotice = useJourneyReminderNotice();
  const lastPoint = journey && latestJourneyPoint(latestJourneyPoint(journey.location, point), lastBackgroundPoint(dataScope, journey.id));
  useEffect(() => {
    if (!active || !tracking || !focused) return;
    let stop: (() => void) | undefined;
    const follow = (state: string | null | undefined) => {
      stop?.();
      setWatching(false);
      stop = state !== 'background' && state !== 'inactive' ? watchLocation(sample => {
        setWatching(true);
        setPoint(sample);
        shareTrackedPoint(sample);
      }, error => { setWatching(false); setTracking(false); setMessage(error); }) : undefined;
    };
    follow(AppState.currentState);
    const subscription = AppState.addEventListener('change', follow);
    return () => { stop?.(); subscription.remove(); };
  }, [active, tracking, focused, id]);

  useEffect(() => {
    if (!supportsBackgroundLocation || !active || !focused || typeof id !== 'string') return;
    const read = () => {
      const sample = backgroundLocation(dataScope, id);
      setBackground(sample.active);
      if (sample.point && !tracking) setPoint(previous => latestJourneyPoint(previous, sample.point));
    };
    read();
    const timer = setInterval(read, 5000);
    return () => clearInterval(timer);
  }, [active, dataScope, focused, id, tracking]);

  const pointNeedsSave = !!(active && point && journey && latestJourneyPoint(journey.location, point) !== journey.location);
  const savePoint = useEffectEvent((sample: Point) => {
    void update(current => ({ ...current, journeys: current.journeys.map(item =>
      item.id === id && item.status === 'active' ? { ...item, location: latestJourneyPoint(item.location, sample) } : item) }));
  });
  useEffect(() => {
    if (pointNeedsSave && point) savePoint(point);
  }, [point, pointNeedsSave]);

  async function backgroundAction(enable: boolean, expectedArrival: number) {
    if (typeof id !== 'string') return;
    setBackgroundBusy(true);
    try {
      if (enable) await startBackgroundLocation(dataScope, id, expectedArrival);
      else {
        if (lastPoint && !await update(current => ({ ...current, journeys: current.journeys.map(item =>
          item.id === id ? { ...item, location: latestJourneyPoint(item.location, lastPoint) } : item) }))) {
          setMessage('The latest location could not be saved.');
        }
        await stopBackgroundLocation();
      }
      setBackground(enable);
      setBackgroundConsent(false);
    } catch (failure) {
      setMessage(failure instanceof Error ? failure.message : 'Could not update background location.');
    } finally { setBackgroundBusy(false); }
  }

  async function change(edit: (current: Journey) => Journey, success: string) {
    setBusy(true);
    const saved = await update(current => {
      const active = current.journeys.find(item => item.id === id && item.status === 'active');
      if (!active) throw new Error('This journey is no longer active.');
      return { ...current, journeys: current.journeys.map(item => item.id === id ? edit(active) : item) };
    });
    if (saved) { setMessage(success); setConfirm(undefined); }
    setBusy(false);
  }

  async function lookUpAddress(sample: Point) {
    setLookingUp(true);
    try {
      const address = await lookupLocationAddress(sample);
      if (!address) { setMessage('No address is available. The saved coordinates and Maps link are still usable.'); return; }
      if (await update(current => ({
        ...current, journeys: current.journeys.map(item => item.id === id
          ? { ...item, location: latestJourneyPoint(item.location, { ...sample, address }) } : item),
      }))) setMessage('Address looked up for the recorded location.');
    } catch { setMessage('Address lookup is unavailable. Use the saved coordinates or Maps link.'); }
    finally { setLookingUp(false); }
  }

  const minutes = journey ? Math.max(0, Math.floor(((journey.endedAt ?? now) - journey.startedAt) / 60_000)) : 0;
  return <Screen title={journey?.destination ?? 'Journey'}>
    {journey ? <>
      {status === 'missed' && <>
      <View style={arrivalStyles.banner}>
        <Icon name="sos" size={25} tint={color.danger} />
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" style={[typeStyle.title, { color: color.danger }]}>Missed arrival</Text>
          <Copy>NOVA hasn’t received an arrival confirmation.</Copy>
        </View>
      </View>
      <Card>
        <Heading>Last known location</Heading>
        <Copy>{lastPoint ? lastPoint.address ?? pointLabel(lastPoint) :
          'No location was recorded. Missing GPS data does not indicate an emergency.'}</Copy>
        {lastPoint && <Copy>{lastPoint.recordedAt ? new Date(lastPoint.recordedAt).toLocaleString() : 'Recording time unavailable'}</Copy>}
        {lastPoint && <Button label="Open last location in Google Maps" tone="quiet"
          onPress={() => Linking.openURL(mapSearch(lastPoint.latitude + ',' + lastPoint.longitude)).catch(() => setMessage('Maps could not be opened.'))} />}
      </Card>
      <Card><Heading>Have you arrived safely?</Heading>
        <Button label="Confirm arrival" disabled={busy} onPress={() => change(item =>
          endJourney(item, 'completed', Date.now(), lastPoint), 'Arrival saved.')} />
        <Button label="Speak to NOVA about this arrival" tone="quiet" onPress={() =>
          router.push({ pathname: '/modes', params: { tab: 'assistant', voiceJourney: journey.id } })} />
      </Card>
      <Card><Heading>Reach out</Heading>
        <Button label="Review emergency SMS or call" tone="danger"
          onPress={() => router.push({ pathname: '/sos', params: { journey: journey.id, arrival: 'missed' } })} />
        {confirm === 'false-alarm' ? <Row>
          <Button label="Keep alert" tone="quiet" onPress={() => setConfirm(undefined)} />
          <Button label="Confirm false alarm" disabled={busy} onPress={() => change(item =>
            endJourney(item, 'completed', Date.now(), lastPoint, 'false-alarm'), 'False alarm dismissed.')} />
        </Row> : <Button label="Dismiss as false alarm" tone="quiet" onPress={() => setConfirm('false-alarm')} />}
      </Card>
    </>}
      <Card><Heading>{status?.toUpperCase()}</Heading>
        <Copy>Arrival monitoring: {status === 'paused' ? 'Paused' : status === 'missed' ? 'Arrival unconfirmed' :
          active ? 'Active' : 'Ended'}</Copy>
        {active && <Copy>Device reminders: {Platform.OS === 'web' ? 'In-app only' : !data.preferences.reminders ? 'Off' :
          reminderNotice ?? 'Enabled. Delivery depends on device settings.'}</Copy>}
        {active && <Copy>If you miss your arrival time, NOVA prompts you and warns again after the grace period. You choose whether to open an SMS draft.</Copy>}
        <Copy>From {journey.origin}</Copy>
        <Copy>Started {new Date(journey.startedAt).toLocaleString()} · {minutes} min elapsed</Copy>
        <Copy>Expected arrival {new Date(journey.eta).toLocaleString()} · {journey.graceMinutes ?? 5} min grace</Copy>
        {journey.arrivalResponse === 'false-alarm' && <Copy>Resolved as a false alarm.</Copy>}
        <Button label="Open route and travel estimates" tone="quiet" onPress={() => {
          const query = new URLSearchParams({ api: '1', origin: journey.origin, destination: journey.destination });
          Linking.openURL('https://www.google.com/maps/dir/?' + query).catch(() => setMessage('Maps could not be opened.'));
        }} />
        {!!journey.note && <Copy>{journey.note}</Copy>}
        {!!journey.checkIns.length && <Copy>Last check-in {new Date(journey.checkIns.at(-1)!).toLocaleString()}</Copy>}
      </Card>
      {(active || hasMonitor) && cloud.userId && <Card><Heading>Unattended push monitoring</Heading>
        <Copy>{journey.cloudMonitor ? serverStatus?.revision === journey.cloudMonitor.revision
          ? 'Server acknowledged: ' + serverStatus.state + '. ' + (serverStatus.workerActive
            ? 'The deadline worker checked in recently.'
            : 'No recent worker check-in. Keep using the local safety tools.')
          : 'Waiting for the server to acknowledge your latest changes. The server may still act on the last acknowledged settings.'
          : 'Off. Enable to send private push alerts to you and accepted NOVA contacts after a missed arrival.'}</Copy>
        {!hasMonitor && journey.contactIds.length > 8 && <Copy>Choose at most eight trusted contacts before arming.</Copy>}
        {!hasMonitor && active && <Button label="Arm cloud monitoring" disabled={busy || journey.eta <= now || journey.contactIds.length > 8} onPress={() =>
          change(item => ({ ...item, cloudMonitor: newCloudMonitor() }), 'Cloud monitoring requested. Check server acknowledgement.')} />}
        {hasMonitor && active && !journey.cloudMonitor?.disabled && <>
          <Field label="Private message for opted-in recipients" value={cloudMessage} maxLength={500} onChangeText={setCloudMessage} />
          <Button label="Save emergency message" tone="quiet" disabled={busy || cloudMessage === journey.cloudMonitor?.message} onPress={() =>
            change(item => ({ ...item, cloudMonitor: { ...item.cloudMonitor!, message: cloudMessage.trim() } }), 'Emergency message saved locally.')} />
          <Button label={journey.cloudMonitor?.shareLocation ? 'Stop sharing tracked GPS with cloud alerts' : 'Share new tracked GPS with cloud alerts'} tone="quiet"
            disabled={busy} onPress={() => change(item => ({ ...item, cloudMonitor: { ...item.cloudMonitor!,
              shareLocation: !item.cloudMonitor!.shareLocation, point: undefined } }), 'Location preference saved locally.')} />
          <Button label="Stop cloud monitoring for this journey" tone="quiet" disabled={busy} onPress={() =>
            change(item => ({ ...item, cloudMonitor: { ...item.cloudMonitor!, disabled: true } }), 'Stop requested. Check server acknowledgement.')} />
        </>}
        <Button label="Set up push and contact consent" tone="quiet" onPress={() => router.push('/emergency-alerts')} />
      </Card>}
      <Card><Heading>Selected contacts</Heading>
        {data.contacts.filter(contact => journey.contactIds.includes(contact.id)).map(contact => <Copy key={contact.id}>{contact.name} · {contact.phone}</Copy>)}
        {!journey.contactIds.length && <Copy>No contacts selected.</Copy>}
      </Card>
      {active && <>
        {status === 'overdue' && <Notice>Expected arrival passed. Confirm arrival during the grace period.</Notice>}
        {status === 'paused' && <Notice>Journey alerts are paused. Set a future arrival time before resuming if the ETA has passed.</Notice>}
        <Button label={status === 'paused' ? 'Resume journey alerts' : 'Pause journey alerts'} tone="quiet"
          disabled={busy || (status === 'paused' && now >= journey.eta)}
          onPress={() => change(item => setArrivalPaused(item, !item.arrivalPaused, Date.now()), status === 'paused' ? 'Journey alerts resumed.' : 'Journey alerts paused.')} />
        {Platform.OS !== 'web' && (!data.preferences.reminders || reminderNotice) && <>
          <Notice>{!data.preferences.reminders ? 'Device journey reminders are off.' : reminderNotice}</Notice>
          <Button label="Allow device reminders" tone="quiet" onPress={async () => {
            try {
              if (await enableReminders()) {
                await update(current => ({ ...current, preferences: { ...current.preferences, reminders: true } }));
              } else setMessage('Allow NOVA notifications in device settings to receive alerts.');
            } catch { setMessage('Notification permission could not be opened.'); }
          }} />
          {Platform.OS === 'android' && reminderNotice?.startsWith('Android') &&
            <Button label="Allow exact alarms" tone="quiet" onPress={async () => {
              try { await allowExactArrivalAlerts(); }
              catch { setMessage('Exact-alarm settings could not be opened.'); }
            }} />}
        </>}
        {status !== 'paused' && (now >= nextCheckIn(journey) ? <Notice>Check-in overdue. This does not establish an emergency.</Notice> :
          <Copy>Next check-in {new Date(nextCheckIn(journey)).toLocaleTimeString()}</Copy>)}
        <Row>
          <Button label="I’m safe" disabled={busy} onPress={() => change(item => recordCheckIn(item, Date.now(), lastPoint), 'Safety check-in saved.')} />
          <Button label="Extend 15 minutes" tone="quiet" disabled={busy} onPress={() => change(item => extendJourney(item, Date.now()), 'Expected arrival extended.')} />
          <Button label="Edit journey" tone="quiet" onPress={() => router.push({ pathname: '/journey-edit', params: { id } })} />
        </Row>
        <Card><Heading>Foreground location</Heading>
          <Copy>{tracking && focused ? (watching ? 'Foreground tracking active.' : 'Waiting for a foreground GPS update.') : 'Foreground tracking is off.'}</Copy>
          <Copy>{lastPoint ? (lastPoint.address ?? pointLabel(lastPoint)) + (lastPoint.recordedAt ? ' · ' + new Date(lastPoint.recordedAt).toLocaleString() : '') : 'Location updates run only while this screen is open on a supported device or browser.'}</Copy>
          <Button label={tracking ? 'Stop location updates' : 'Start location updates'} tone="quiet" onPress={async () => {
            if (tracking) { setTracking(false); return; }
            try { setPoint(await currentLocation()); setTracking(true); }
            catch (error) { setMessage((error as Error).message); }
          }} />
          {lastPoint && Platform.OS !== 'web' && !lastPoint.address && <Button label={lookingUp ? 'Looking up address…' : 'Look up saved location address'}
            tone="quiet" disabled={lookingUp} onPress={() => lookUpAddress(lastPoint)} />}
        </Card>
        {supportsBackgroundLocation && <Card><Heading>Background location</Heading>
          <Copy>{background ? 'Background sampling is enabled for this journey.' : 'Background sampling is off.'}</Copy>
          {backgroundConsent ? <>
            <Copy>Keep only the latest location on this device while this journey runs, until its current ETA or up to 12 hours. NOVA does not share it automatically.</Copy>
            <Row><Button label="Allow background tracking" disabled={backgroundBusy} onPress={() => backgroundAction(true, journey.eta)} />
              <Button label="Keep off" tone="quiet" disabled={backgroundBusy} onPress={() => setBackgroundConsent(false)} /></Row>
          </> : <Button label={background ? 'Stop background tracking' : 'Set up background tracking'} tone="quiet" disabled={backgroundBusy}
            onPress={() => background ? backgroundAction(false, journey.eta) : setBackgroundConsent(true)} />}
        </Card>}
        {confirm && confirm !== 'false-alarm' ? <Row>
          <Button label="Keep journey active" tone="quiet" onPress={() => setConfirm(undefined)} />
          <Button label={confirm === 'completed' ? 'Confirm arrival' : 'Confirm cancel journey'} tone={confirm === 'cancelled' ? 'danger' : 'primary'}
            disabled={busy} onPress={() => change(item => endJourney(item, confirm === 'cancelled' ? 'cancelled' : 'completed', Date.now(), lastPoint), confirm === 'cancelled' ? 'Journey cancelled.' : 'Arrival saved.')} />
        </Row> : <Row>
          <Button label="Mark arrival" onPress={() => setConfirm('completed')} />
          <Button label="Cancel journey" tone="danger" onPress={() => setConfirm('cancelled')} />
        </Row>}
        {status !== 'paused' && data.preferences.escalation === 'offer-sos' && now >= nextCheckIn(journey) && now < nextCheckIn(journey) + 5 * 60_000 &&
          <Copy>You have a five-minute grace period to check in. SOS remains available from the dashboard.</Copy>}
        {status !== 'paused' && data.preferences.escalation === 'offer-sos' && now >= nextCheckIn(journey) + 5 * 60_000 &&
          <Button label="Open SOS options" tone="danger" onPress={() => router.push({ pathname: '/sos', params: { journey: journey.id } })} />}
      </>}
    </> : <Copy>Journey could not be found.</Copy>}
    {!!message && <Notice>{message}</Notice>}
  </Screen>;
}

const arrivalStyles = StyleSheet.create({
  banner: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 18, backgroundColor: color.coral },
});
