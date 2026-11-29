import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Chip, ChipButton, Icon, IconBox, typeStyle } from '@/nova/design';
import { newCloudMonitor } from '@/nova/cloud/emergency';
import { currentLocation } from '@/nova/device';
import { id, journeyStatus, latestJourneyPoint, nextCheckIn, pointLabel, validJourneyTiming, type Journey, type Point } from '@/nova/model';
import { useClock } from '@/nova/reminders';
import { useNova } from '@/nova/store';
import { Button, Card, color, Copy, Field, Heading, Notice, Row } from '@/nova/ui';

export function JourneyList() {
  const { data } = useNova();
  const now = useClock();
  const journeys = [...data.journeys].reverse();
  const active = journeys.filter(journey => journey.status === 'active');
  const history = journeys.filter(journey => journey.status !== 'active');
  return <>
    <View style={journeyStyles.sectionHeading}>
      <Text accessibilityRole="header" style={typeStyle.section}>Active journeys</Text>
      {!!active.length && <ChipButton name="plus" label="New journey" onPress={() => router.push('/journey-edit')} />}
    </View>
    {!active.length && <Card tone="lavender">
      <View style={journeyStyles.empty}><IconBox name="route" />
        <View style={{ flex: 1 }}><Text style={typeStyle.label}>No active journeys</Text>
          <Text style={typeStyle.small}>Start a journey to set an arrival time.</Text></View>
      </View>
      <Button label="＋ New journey" onPress={() => router.push('/journey-edit')} />
    </Card>}
    {active.map(journey => <JourneyRow key={journey.id} journey={journey} now={now} active />)}
    <Text accessibilityRole="header" style={typeStyle.section}>Journey history</Text>
    {history.length ? <View style={journeyStyles.history}>{history.map(journey =>
      <JourneyRow key={journey.id} journey={journey} now={now} />)}</View> :
      <Card><Copy>No completed or cancelled journeys yet.</Copy></Card>}
    {!active.length && <Card><Heading>Make time for a check-in</Heading><Copy>None scheduled</Copy>
      <Button label="Schedule a check-in" tone="quiet" onPress={() => router.push('/journey-edit')} />
    </Card>}
  </>;
}

function JourneyRow({ journey, now, active = false }: { journey: Journey; now: number; active?: boolean }) {
  const status = journeyStatus(journey, now);
  const due = nextCheckIn(journey);
  const time = (value: number) => new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const label = status.charAt(0).toUpperCase() + status.slice(1);

  return <Pressable accessibilityRole="button" accessibilityLabel={journey.origin + ' to ' + journey.destination + ', ' + label}
    onPress={() => router.push({ pathname: '/journey', params: { id: journey.id } })}
    style={({ pressed }) => [active ? journeyStyles.active : journeyStyles.row, pressed && { opacity: 0.65 }]}>
    <View style={journeyStyles.sectionHeading}>
      <View style={journeyStyles.route}><IconBox name="route" size={active ? 35 : 29} />
        <View style={{ flex: 1 }}><Text numberOfLines={2} style={typeStyle.label}>{journey.destination}</Text>
          <Text numberOfLines={2} style={typeStyle.small}>From {journey.origin}</Text></View>
      </View>
      <Chip label={label} paint={status === 'completed' ? 'mint' : status === 'active' ? 'lavender' : 'coral'} />
      <Icon name="right" size={15} />
    </View>
    {active && status !== 'paused' ? <View style={journeyStyles.metrics}>
      <View style={{ flex: 1 }}><Text style={typeStyle.small}>ETA</Text><Text style={typeStyle.label}>{time(journey.eta)}</Text></View>
      <View style={{ flex: 1 }}><Text style={typeStyle.small}>Check-in</Text>
        <Text style={[typeStyle.label, now >= due && { color: color.danger }]}>{now >= due ? 'Due now' : time(due)}</Text></View>
    </View> : <Text style={[typeStyle.small, { marginLeft: 37 }]}>{new Date(journey.endedAt ?? journey.startedAt).toLocaleDateString()}</Text>}
  </Pressable>;
}

const journeyStyles = StyleSheet.create({
  sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 },
  empty: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 6 },
  active: { gap: 10, padding: 10, borderRadius: 16, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface },
  history: { backgroundColor: color.surface, borderRadius: 14, borderWidth: 1, borderColor: color.border },
  row: { padding: 10, gap: 4, borderBottomColor: color.border, borderBottomWidth: StyleSheet.hairlineWidth },
  route: { flex: 1, minWidth: 95, flexDirection: 'row', alignItems: 'center', gap: 8 },
  metrics: { flexDirection: 'row', gap: 8, backgroundColor: color.lavender, borderRadius: 12, padding: 8 },
});

export function JourneyForm({ journey, initialDestination }: { journey?: Journey; initialDestination?: string }) {
  const { data, update, cloud } = useNova();
  const [origin, setOrigin] = useState(journey?.origin ?? '');
  const [destination, setDestination] = useState(journey?.destination ?? initialDestination ?? '');
  const [note, setNote] = useState(journey?.note ?? '');
  const [minutes, setMinutes] = useState(() => String(journey ? Math.max(1, Math.ceil((journey.eta - Date.now()) / 60_000)) : 30));
  const [interval, setInterval] = useState(String(journey?.interval ?? data.preferences.interval));
  const [selected, setSelected] = useState(journey?.contactIds ?? data.contacts.filter(contact => contact.primary).map(contact => contact.id));
  const [point, setPoint] = useState<Point>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);

  const [grace, setGrace] = useState(String(journey?.graceMinutes ?? 5));
  const [absolute, setAbsolute] = useState(!!journey);
  const initialArrival = journey ? new Date(journey.eta) : undefined;
  const [date, setDate] = useState(initialArrival
    ? [initialArrival.getFullYear(), initialArrival.getMonth() + 1, initialArrival.getDate()].map(part => String(part).padStart(2, '0')).join('-') : '');
  const [time, setTime] = useState(initialArrival
    ? [initialArrival.getHours(), initialArrival.getMinutes()].map(part => String(part).padStart(2, '0')).join(':') : '');
  const [arrivalEdited, setArrivalEdited] = useState(false);
  const [monitor, setMonitor] = useState(false);

  async function save() {
    if ((monitor || (journey?.cloudMonitor && !journey.cloudMonitor.disabled)) && selected.length > 8) {
      setMessage('Select at most eight contacts for cloud monitoring.');
      return;
    }
    const etaMinutes = Number(minutes);
    const checkInMinutes = Number(interval);
    if (!origin.trim() || !destination.trim() || !validJourneyTiming(absolute ? 1 : etaMinutes, checkInMinutes)) {
      setMessage('Enter a start, destination, arrival in 1–1440 minutes, and check-in interval in 1–180 minutes.');
      return;
    }
    const now = Date.now();
    const graceMinutes = Number(grace);
    if (!/^\d+$/.test(grace) || graceMinutes < 1 || graceMinutes > 120) {
      setMessage('Enter an arrival grace period from 1 to 120 minutes.');
      return;
    }
    const local = new Date(date + 'T' + time);
    const [year, month, day] = date.split('-').map(Number);
    const [hour, minute] = time.split(':').map(Number);
    const validLocal = /^\d{4}-\d{2}-\d{2}$/.test(date) && /^\d{2}:\d{2}$/.test(time) &&
      local.getFullYear() === year && local.getMonth() + 1 === month && local.getDate() === day &&
      local.getHours() === hour && local.getMinutes() === minute;
    const changedArrival = !journey || !!arrivalEdited;
    const eta = !changedArrival && journey ? journey.eta : absolute ? +local : now + etaMinutes * 60_000;
    if (changedArrival && ((absolute && !validLocal) || eta <= now)) {
      setMessage('Enter a valid future arrival date and local time.');
      return;
    }
    setBusy(true);
    const journeyId = journey?.id ?? id();
    const saved = await update(current => {
      const existing = current.journeys.find(item => item.id === journeyId);
      if (journey && existing?.status !== 'active') throw new Error('This journey is no longer active.');
      const next: Journey = {
        id: journeyId, origin: origin.trim(), destination: destination.trim(), note: note.trim(),
        contactIds: selected.filter(id => current.contacts.some(contact => contact.id === id)),
        startedAt: existing?.startedAt ?? now, eta: changedArrival ? eta : existing?.eta ?? eta, interval: checkInMinutes,
        graceMinutes, arrivalPaused: existing?.arrivalPaused,
        escalationHandoffs: existing?.escalationHandoffs,
        cloudMonitor: existing?.cloudMonitor ?? (monitor && cloud?.userId ? newCloudMonitor() : undefined),
        missedAt: !changedArrival && graceMinutes === (existing?.graceMinutes ?? 5) ? existing?.missedAt : undefined,
        checkIns: existing?.checkIns ?? [], status: 'active', location: latestJourneyPoint(existing?.location, point),
      };
      return { ...current, journeys: existing ? current.journeys.map(item => item.id === journeyId ? next : item) : [...current.journeys, next] };
    });
    if (saved) {
      if (journey && router.canGoBack()) router.back();
      else router.replace({ pathname: '/journey', params: { id: journeyId } });
    }
    setBusy(false);
  }

  return <>
    <Field label="Starting location" value={origin} onChangeText={text => { setOrigin(text); setPoint(undefined); }} maxLength={180} />
    <Button label={locating ? 'Finding location…' : 'Use current location'} tone="quiet" disabled={locating} onPress={async () => {
      setLocating(true); setMessage('');
      try { const location = await currentLocation(); setPoint(location); setOrigin(pointLabel(location)); }
      catch (error) { setMessage((error as Error).message); }
      finally { setLocating(false); }
    }} />
    <Field label="Destination" value={destination} onChangeText={setDestination} maxLength={180} />
    <Button label={absolute ? 'Use minutes from now instead' : 'Choose an arrival date and time'} tone="quiet"
      onPress={() => { setAbsolute(!absolute); setArrivalEdited(true); }} />
    {absolute ? <Row>
      <Field label="Arrival date (YYYY-MM-DD)" value={date} onChangeText={value => { setDate(value); setArrivalEdited(true); }} maxLength={10} />
      <Field label="Local arrival time (HH:MM)" value={time} onChangeText={value => { setTime(value); setArrivalEdited(true); }} maxLength={5} />
    </Row> : <Field label="Expected arrival in minutes" value={minutes}
      onChangeText={value => { setMinutes(value); setArrivalEdited(true); }} keyboardType="numeric" maxLength={4} />}
    <Field label="Arrival grace period (minutes)" value={grace} onChangeText={setGrace} keyboardType="number-pad" maxLength={3} />
    <Field label="Check in every (minutes)" value={interval} onChangeText={setInterval} keyboardType="numeric" maxLength={3} />
    <Field label="Journey note" value={note} onChangeText={setNote} multiline maxLength={1000} />
    <Card><Heading>Trusted contacts</Heading>
      <Copy>Selected contacts appear in your journey. NOVA does not notify them automatically.</Copy>
      <Row>{data.contacts.map(contact => <Button key={contact.id} label={contact.name} selected={selected.includes(contact.id)}
        tone={selected.includes(contact.id) ? 'primary' : 'quiet'}
        onPress={() => setSelected(ids => ids.includes(contact.id) ? ids.filter(id => id !== contact.id) : [...ids, contact.id])} />)}</Row>
      <Button label="Manage trusted contacts" tone="quiet" onPress={() => router.push('/contacts')} />
    </Card>
    {!journey && cloud?.userId && <Card><Heading>Unattended push alerts</Heading>
      <Copy>Share this journey’s deadline and selected contacts with NOVA’s backend. Only paired contacts who accepted alerts can receive push. Location sharing starts off.</Copy>
      <Button label={monitor ? 'Cloud monitoring selected' : 'Enable cloud monitoring'} selected={monitor}
        tone="quiet" onPress={() => setMonitor(!monitor)} />
    </Card>}
    {!!message && <Notice>{message}</Notice>}
    <Button label={journey ? 'Save journey changes' : 'Start journey'} disabled={busy} onPress={save} />
  </>;
}
