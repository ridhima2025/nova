import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { notifyReminder } from './device';
import { nextCheckIn } from './model';
import { useNova } from './store';

export function useClock() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') setNow(Date.now());
    });
    return () => { clearInterval(timer); subscription.remove(); };
  }, []);
  return now;
}

export function JourneyReminders() {
  const { data } = useNova();
  const notified = useRef(new Set<string>());
  const now = useClock();
  useEffect(() => {
    if (!data.preferences.reminders) return;
    for (const journey of data.journeys) {
      if (journey.status !== 'active') continue;
      const checkIn = nextCheckIn(journey);
      const due = now >= journey.eta ? journey.eta : now >= checkIn ? checkIn : undefined;
      if (!due) continue;
      const key = journey.id + ':' + due;
      if (!notified.current.has(key)) {
        notified.current.add(key);
        notifyReminder('Open NOVA to update your journey or confirm arrival.');
      }
    }
  }, [now, data.journeys, data.preferences.reminders]);
  return null;
}
