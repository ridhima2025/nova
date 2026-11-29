import { useRouter, useLocalSearchParams } from 'expo-router';
import { Linking } from 'react-native';
import { useState } from 'react';
import { id, mapSearch, validDate, type Trip } from '@/nova/model';
import { useNova } from '@/nova/store';
import { Button, Card, Copy, Field, Heading, Notice, Row, Screen } from '@/nova/ui';

const fields = [
  ['destination', 'Destination'], ['country', 'Destination country'], ['departure', 'Departure (YYYY-MM-DD)'],
  ['returnDate', 'Return (YYYY-MM-DD)'], ['accommodation', 'Accommodation'],
  ['transport', 'Transport'], ['itinerary', 'Itinerary'], ['addresses', 'Important addresses'],
] as const;
const blank: Omit<Trip, 'id'> = {
  destination: '', country: '', departure: '', returnDate: '', accommodation: '', transport: '', itinerary: '', addresses: '',
};

export default function TripsScreen() {
  const router = useRouter();
  const { data, update } = useNova();
  const { new: newTrip } = useLocalSearchParams<{ new?: string }>();
  const [draft, setDraft] = useState<Trip | null>(newTrip === '1' ? { ...blank, id: id() } : null);
  const [remove, setRemove] = useState<string>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!draft) return;
    const item = { ...draft };
    for (const [key] of fields) item[key] = item[key].trim();
    if (!item.destination || !item.country || !validDate(item.departure) || !validDate(item.returnDate) || item.returnDate < item.departure) {
      setMessage('Enter a destination, country, and valid dates. Return must be on or after departure.');
      return;
    }
    setBusy(true);
    if (await update(current => ({
      ...current, trips: current.trips.some(trip => trip.id === item.id)
        ? current.trips.map(trip => trip.id === item.id ? item : trip) : [...current.trips, item],
    }))) { setDraft(null); setMessage('Trip saved on this device.'); }
    setBusy(false);
  }

  return <Screen title="Trip planner" subtitle="Keep the details you need in one place, available offline.">
    <Row><Button label="Travel checklist" tone="quiet" onPress={() => router.push('/checklist')} />
      <Button label="Saved travel information" tone="quiet" onPress={() => router.push('/travel-info')} /></Row>
    {draft ? <Card><Heading>{data.trips.some(item => item.id === draft.id) ? 'Edit trip' : 'New trip'}</Heading>
      {fields.map(([key, label]) => <Field key={key} label={label} value={draft[key]}
        maxLength={key === 'departure' || key === 'returnDate' ? 10 : 1000}
        multiline={key === 'itinerary' || key === 'addresses'}
        onChangeText={text => setDraft(current => current ? { ...current, [key]: text } : null)} />)}
      <Row><Button label={busy ? 'Saving…' : 'Save trip'} disabled={busy} onPress={save} />
        <Button label="Cancel edit" tone="quiet" disabled={busy} onPress={() => { setDraft(null); setMessage(''); }} /></Row>
    </Card> : <Button label="Create trip" onPress={() => { setDraft({ ...blank, id: id() }); setMessage(''); }} />}
    {!!message && <Notice>{message}</Notice>}
    {!data.trips.length && !draft && <Copy>No trips saved yet.</Copy>}
    {data.trips.map(trip => <Card key={trip.id}>
      <Heading>{trip.destination}, {trip.country}</Heading>
      <Copy>{trip.departure} to {trip.returnDate} · Your saved details</Copy>
      <Button label="Open destination in Maps" tone="quiet" onPress={() => {
        Linking.openURL(mapSearch([trip.destination, trip.country].join(', '))).catch(() => setMessage('Maps could not open. Your trip details are still available here.'));
      }} />
      {fields.slice(4).map(([key, label]) => trip[key] ? <Copy key={key}>{label} · {trip[key]}</Copy> : null)}
      {remove === trip.id ? <Row>
        <Button label="Keep trip" tone="quiet" onPress={() => setRemove(undefined)} />
        <Button label="Confirm delete trip" tone="danger" onPress={async () => {
          if (await update(current => ({ ...current, trips: current.trips.filter(item => item.id !== trip.id) }))) {
            setRemove(undefined);
            if (draft?.id === trip.id) setDraft(null);
          }
        }} />
      </Row> : <Row>
        <Button label="Edit trip" tone="quiet" onPress={() => { setDraft(trip); setMessage(''); }} />
        <Button label="Destination resources" tone="quiet" onPress={() => router.push({ pathname: '/destination', params: { id: trip.id } })} />
        <Button label="Delete trip" tone="danger" onPress={() => setRemove(trip.id)} />
      </Row>}
    </Card>)}
  </Screen>;
}
