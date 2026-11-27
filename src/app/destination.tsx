import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Linking } from 'react-native';
import { emergencyDirectory, mapSearch } from '@/nova/model';
import { useNova } from '@/nova/store';
import { Button, Card, Copy, Field, Heading, Notice, Row, Screen } from '@/nova/ui';

export default function DestinationScreen() {
  const { id, category } = useLocalSearchParams<{ id?: string; category?: string }>();
  const { data } = useNova();
  const trip = data.trips.find(item => item.id === id);
  return <Screen title={category === 'emergency' ? 'Emergency resources' : category === 'accommodation' ? 'Find accommodation' : 'Destination resources'} subtitle="Check official guidance and local listings before travelling.">
    <DestinationFields key={trip?.id ?? 'manual'} destination={trip?.destination ?? ''} country={trip?.country ?? ''}
      accommodation={category === 'accommodation'} />
  </Screen>;
}

function DestinationFields({ destination, country, accommodation }: { destination: string; country: string; accommodation: boolean }) {
  const [area, setArea] = useState(destination);
  const [nation, setNation] = useState(country);
  const [error, setError] = useState('');
  const official = emergencyDirectory[Object.keys(emergencyDirectory).find(key => key.toLowerCase() === nation.trim().toLowerCase()) ?? ''];
  function open(url: string) {
    setError('');
    Linking.openURL(url).catch(() => setError('Could not open the link.'));
  }
  function search(category: string) {
    if (!area.trim() && !nation.trim()) { setError('Enter a city or country first.'); return; }
    open(mapSearch(category + ' near ' + [area.trim(), nation.trim()].filter(Boolean).join(', ')));
  }
  return <>
    <Field label="Destination city" value={area} onChangeText={setArea} maxLength={120} />
    <Field label="Country" value={nation} onChangeText={setNation} maxLength={80} />
    <Card><Heading>Official guidance</Heading>
      <Copy>{official ? 'India emergency services · ' + official.phone : 'NOVA has no verified emergency number for this destination. Check the relevant official travel guidance.'}</Copy>
      {official && <Button label="Official emergency number source" tone="quiet" onPress={() => open(official.source)} />}
      <Row>
        <Button label="Government travel advice" tone="quiet" onPress={() => open('https://www.gov.uk/foreign-travel-advice')} />
        <Button label="Indian missions and consulates" tone="quiet" onPress={() => open('https://www.mea.gov.in/indian-mission-abroad.htm')} />
      </Row>
    </Card>
    <Card><Heading>{accommodation ? 'Accommodation search' : 'Local resources'}</Heading>
      <Copy>Map listings are external. NOVA has no verified accommodation or safety ratings.</Copy>
      <Row>{(accommodation ? ['Hotels', 'Hostels', 'Public transport'] :
        ['Police stations', 'Hospitals', 'Embassies and consulates', 'Public transport', 'Hotels'])
        .map(category => <Button key={category} label={category} tone="quiet" onPress={() => search(category)} />)}</Row>
    </Card>
    {!!error && <Notice>{error}</Notice>}
  </>;
}
