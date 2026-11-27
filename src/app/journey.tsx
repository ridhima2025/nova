import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { currentLocation, watchLocation } from '@/nova/device';
import { endJourney, extendJourney, journeyStatus, nextCheckIn, pointLabel, recordCheckIn, type Journey, type Point } from '@/nova/model';
import { useClock } from '@/nova/reminders';
import { useNova } from '@/nova/store';
import { Button, Card, Copy, Heading, Notice, Row, Screen } from '@/nova/ui';

export default function JourneyDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, update } = useNova();
  const journey = data.journeys.find(item => item.id === id);
  const now = useClock();
  const [confirm, setConfirm] = useState<'completed' | 'cancelled'>();
  const [tracking, setTracking] = useState(false);
  const [point, setPoint] = useState<Point>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const focused = useIsFocused();
  const active = journey?.status === 'active';
  useEffect(() => {
    if (!active || !tracking || !focused) return;
    let stop: (() => void) | undefined;
    const follow = (state: string | null | undefined) => {
      stop?.();
      stop = state !== 'background' && state !== 'inactive' ? watchLocation(setPoint, setMessage) : undefined;
    };
    follow(AppState.currentState);
    const subscription = AppState.addEventListener('change', follow);
    return () => { stop?.(); subscription.remove(); };
  }, [active, tracking, focused, id]);

  async function change(edit: (current: Journey) => Journey, success: string) {
    setBusy(true);
    const saved = await update(current => {
      const active = current.journeys.find(item => item.id === id && item.status === 'active');
      if (!active) throw new Error('This journey is no longer active.');
      return { ...current, journeys: current.journeys.map(item => item.id === id ? edit(active) : item) };
    });
    if (saved) setMessage(success);
    setBusy(false);
  }

  const minutes = journey ? Math.max(0, Math.floor(((journey.endedAt ?? now) - journey.startedAt) / 60_000)) : 0;
  return <Screen title={journey?.destination ?? 'Journey'}>
    {journey ? <>
      <Card><Heading>{journeyStatus(journey, now).toUpperCase()}</Heading>
        <Copy>From {journey.origin}</Copy>
        <Copy>Started {new Date(journey.startedAt).toLocaleString()} · {minutes} min elapsed</Copy>
        <Copy>Expected arrival {new Date(journey.eta).toLocaleString()}</Copy>
        {!!journey.note && <Copy>{journey.note}</Copy>}
        {!!journey.checkIns.length && <Copy>Last check-in {new Date(journey.checkIns.at(-1)!).toLocaleString()}</Copy>}
      </Card>
      <Card><Heading>Selected contacts</Heading>
        {data.contacts.filter(contact => journey.contactIds.includes(contact.id)).map(contact => <Copy key={contact.id}>{contact.name} · {contact.phone}</Copy>)}
        {!journey.contactIds.length && <Copy>No contacts selected.</Copy>}
      </Card>
      {active && <>
        {now >= journey.eta && <Notice>Expected arrival passed. Confirm arrival or extend the journey.</Notice>}
        {now >= nextCheckIn(journey) ? <Notice>Check-in overdue. This does not establish an emergency.</Notice> :
          <Copy>Next check-in {new Date(nextCheckIn(journey)).toLocaleTimeString()}</Copy>}
        <Row>
          <Button label="I’m safe" disabled={busy} onPress={() => change(item => recordCheckIn(item, Date.now(), point), 'Safety check-in saved.')} />
          <Button label="Extend 15 minutes" tone="quiet" disabled={busy} onPress={() => change(item => extendJourney(item, Date.now()), 'Expected arrival extended.')} />
          <Button label="Edit journey" tone="quiet" onPress={() => router.push({ pathname: '/journey-edit', params: { id } })} />
        </Row>
        <Card><Heading>Foreground location</Heading>
          <Copy>{point ? pointLabel(point) : 'Location updates run only while this screen is open on a supported device or browser.'}</Copy>
          <Button label={tracking ? 'Stop location updates' : 'Start location updates'} tone="quiet" onPress={async () => {
            if (tracking) { setTracking(false); return; }
            try { setPoint(await currentLocation()); setTracking(true); }
            catch (error) { setMessage((error as Error).message); }
          }} />
        </Card>
        {confirm ? <Row>
          <Button label="Keep journey active" tone="quiet" onPress={() => setConfirm(undefined)} />
          <Button label={confirm === 'completed' ? 'Confirm arrival' : 'Confirm cancel journey'} tone={confirm === 'cancelled' ? 'danger' : 'primary'}
            disabled={busy} onPress={() => change(item => endJourney(item, confirm, Date.now(), point), confirm === 'completed' ? 'Arrival saved.' : 'Journey cancelled.')} />
        </Row> : <Row>
          <Button label="Mark arrival" onPress={() => setConfirm('completed')} />
          <Button label="Cancel journey" tone="danger" onPress={() => setConfirm('cancelled')} />
        </Row>}
        {data.preferences.escalation === 'offer-sos' && now >= nextCheckIn(journey) &&
          <Button label="Open SOS options" tone="danger" onPress={() => router.push({ pathname: '/sos', params: { journey: journey.id } })} />}
      </>}
    </> : <Copy>Journey could not be found.</Copy>}
    {!!message && <Notice>{message}</Notice>}
  </Screen>;
}
