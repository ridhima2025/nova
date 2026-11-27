
import { Stack } from 'expo-router';
import { JourneyReminders } from '@/nova/reminders';
import { NovaProvider } from '@/nova/store';
import { StatusBar } from 'expo-status-bar';

export default function RootLayout() {
  return (
    <NovaProvider>
      <JourneyReminders />
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false }} />
    </NovaProvider>
  );
}
