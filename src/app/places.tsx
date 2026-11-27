import { useState } from 'react';
import { Linking } from 'react-native';
import { currentLocation } from '@/nova/device';
import { mapSearch, pointLabel } from '@/nova/model';
import { Button, Card, Copy, Field, Heading, Notice, Row, Screen } from '@/nova/ui';

const categories = ['Police stations', 'Hospitals', 'Pharmacies', 'Public transport', 'Public libraries', 'Public places'];
export default function PlacesScreen() {
  const [near, setNear] = useState('');
  const [query, setQuery] = useState('');
  const [message, setMessage] = useState('');
  const [locating, setLocating] = useState(false);
  function search(term: string) {
    if (!term.trim() || !near.trim()) { setMessage('Enter what to look for and a nearby area, or use your current location.'); return; }
    setMessage('');
    Linking.openURL(mapSearch(term.trim() + ' near ' + near.trim())).catch(() => setMessage('Maps could not be opened.'));
  }
  return <Screen title="Nearby places" subtitle="Search real map listings for public locations and services.">
    <Field label="Area or address" value={near} onChangeText={setNear} maxLength={180} />
    <Button label={locating ? 'Finding location…' : 'Use current location'} tone="quiet" disabled={locating} onPress={async () => {
      setLocating(true);
      try { setNear(pointLabel(await currentLocation())); setMessage('Location is ready. A map search will share these coordinates with the maps provider.'); }
      catch (error) { setMessage((error as Error).message); }
      finally { setLocating(false); }
    }} />
    <Card><Heading>Search categories</Heading>
      <Copy>Opening a search shares the entered area with Google Maps. Listings and opening hours come from the map provider.</Copy>
      <Row>{categories.map(category => <Button key={category} label={category} tone="quiet" onPress={() => search(category)} />)}</Row>
    </Card>
    <Field label="Search for a place" value={query} onChangeText={setQuery} maxLength={100} />
    <Button label="Open map search" onPress={() => search(query)} />
    {!!message && <Notice>{message}</Notice>}
  </Screen>;
}
