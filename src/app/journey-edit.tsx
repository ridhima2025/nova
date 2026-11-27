import { useLocalSearchParams } from 'expo-router';
import { JourneyForm } from '@/features/journeys';
import { useNova } from '@/nova/store';
import { Copy, Screen } from '@/nova/ui';

export default function JourneyEdit() {
  const { id, destination } = useLocalSearchParams<{ id?: string; destination?: string }>();
  const { data } = useNova();
  const journey = data.journeys.find(item => item.id === id);
  return <Screen title={id ? 'Edit journey' : 'Start a journey'} subtitle="Set your route, expected arrival and safety check-ins.">
    {id && journey?.status !== 'active' ? <Copy>This journey is unavailable for editing.</Copy> : <JourneyForm key={id ?? 'new'} journey={journey} initialDestination={typeof destination === 'string' ? destination.slice(0, 180) : undefined} />}
  </Screen>;
}
