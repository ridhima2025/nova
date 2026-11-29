import { useRootNavigationState, useRouter } from 'expo-router';
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import { emergencyPayload, type EmergencyMonitorStatus } from './cloud/emergency';
import { backgroundLocation, lastBackgroundPoint, reconcileBackgroundLocation } from './background-location';
import { notifyReminder } from './device';
import { listenForJourneyReminder, scheduleJourneyReminders } from './notifications';
import { arrivalDeadline, journeyStatus, latestJourneyPoint, markMissed, nextCheckIn } from './model';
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

let scheduleNotice: string | undefined;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function setScheduleNotice(notice?: string) {
  if (notice === scheduleNotice) return;
  scheduleNotice = notice;
  listeners.forEach(listener => listener());
}
export function useJourneyReminderNotice() {
  return useSyncExternalStore(subscribe, () => scheduleNotice, () => undefined);
}

export function JourneyReminders() {
  const { data, dataScope, ready, update, cloud } = useNova();
  const restored = ready && cloud.status !== 'restoring';
  const router = useRouter();
  const navigationKey = useRootNavigationState()?.key;
  const sent = useRef(new Map<string, number>());
  const busy = useRef(false);
  const reconcileCloud = useEffectEvent(async () => {
    if (!cloud.userId || dataScope !== cloud.userId || busy.current || AppState.currentState === 'background' || AppState.currentState === 'inactive') return;
    busy.current = true;
    try {
      for (const journey of data.journeys) {
        const payload = emergencyPayload(journey, data);
        if (!payload) continue;
        const key = dataScope + ':' + journey.id;
        if ((sent.current.get(key) ?? 0) >= payload.revision) continue;
        try {
          const result = await cloud.emergency<EmergencyMonitorStatus | null>('save', payload);
          if (result?.revision === payload.revision || (!result && (payload.state === 'cancelled' || payload.state === 'completed'))) {
            sent.current.set(key, payload.revision);
          }
        } catch { /* Keep local monitoring and retry on foreground or the next reconciliation. */ }
      }
    } finally { busy.current = false; }
  });
  useEffect(() => {
    if (!restored || !cloud.userId) return;
    void reconcileCloud();
    const timer = setInterval(() => { void reconcileCloud(); }, 20_000);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void reconcileCloud(); });
    return () => { clearInterval(timer); subscription.remove(); };
  }, [restored, cloud.userId, data.journeys, data.contacts]);
  const notified = useRef(new Set<string>());
  const now = useClock();
  const openCloudAlert = useEffectEvent((id: string) => {
    if (cloud.userId && dataScope === cloud.userId) router.push({ pathname: '/emergency-alerts', params: { id } });
  });
  const openJourney = useEffectEvent((scope: string, journeyId: string, deadline?: number) => {
    const journey = dataScope === scope ? data.journeys.find(item => item.id === journeyId) : undefined;
    if (!journey) return;
    if (deadline === arrivalDeadline(journey) && journeyStatus(journey) === 'missed') {
      router.push({ pathname: '/sos', params: { journey: journeyId, arrival: 'missed' } });
    } else {
      router.push({ pathname: '/journey', params: { id: journeyId } });
    }
  });
  useEffect(() => {
    if (restored && navigationKey) {
      return listenForJourneyReminder((scope, journeyId, deadline) => openJourney(scope, journeyId, deadline), id => openCloudAlert(id));
    }
  }, [restored, navigationKey, cloud.userId]);
  const reconcileLocations = useEffectEvent(() => {
    const active = data.journeys.filter(journey => journey.status === 'active');
    const samples = new Map(active.map(item => {
      const location = latestJourneyPoint(item.location, lastBackgroundPoint(dataScope, item.id));
      const monitored = backgroundLocation(dataScope, item.id);
      const point = item.cloudMonitor?.shareLocation && !item.cloudMonitor.disabled && !item.arrivalPaused && monitored.active
        ? latestJourneyPoint(item.cloudMonitor.point, monitored.point) : item.cloudMonitor?.point;
      return [item.id, { location, point, changed: location !== item.location || point !== item.cloudMonitor?.point }];
    }));
    if ([...samples.values()].some(sample => sample.changed)) {
      void update(current => ({
        ...current, journeys: current.journeys.map(item => {
          const sample = samples.get(item.id);
          if (!sample?.changed || item.status !== 'active') return item;
          const monitor = item.cloudMonitor;
          return { ...item, location: latestJourneyPoint(item.location, sample.location),
            cloudMonitor: monitor?.shareLocation && !monitor.disabled && !item.arrivalPaused
              ? { ...monitor, point: latestJourneyPoint(monitor.point, sample.point) } : monitor };
        }),
      }));
    }
    void reconcileBackgroundLocation(dataScope, active.map(journey => journey.id)).catch(() => {});
  });
  useEffect(() => {
    if (!restored) return;
    const reconcile = () => reconcileLocations();
    reconcile();
    const timer = setInterval(reconcile, 30_000);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') reconcile(); });
    return () => { clearInterval(timer); subscription.remove(); };
  }, [restored, dataScope, data.journeys]);
  useEffect(() => {
    if (!restored) return;
    let alive = true;
    const reconcile = () => {
      void scheduleJourneyReminders(data.journeys, data.preferences.reminders, dataScope)
        .then(notice => { if (alive) setScheduleNotice(notice); })
        .catch(() => { if (alive) setScheduleNotice('NOVA could not schedule device alerts. Keep checking this journey and try again in notification settings.'); });
    };
    reconcile();
    const timer = setInterval(reconcile, 60_000);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') reconcile(); });
    return () => { alive = false; clearInterval(timer); subscription.remove(); };
  }, [restored, dataScope, data.journeys, data.preferences.reminders]);
  const missedPending = restored && data.journeys.some(item => !item.missedAt && journeyStatus(item, now) === 'missed');
  const persistMissed = useEffectEvent(() => {
    void update(current => ({ ...current, journeys: current.journeys.map(item => markMissed(item, Date.now())) }));
  });
  useEffect(() => {
    if (missedPending) persistMissed();
  }, [missedPending, data.journeys]);
  useEffect(() => {
    if (Platform.OS !== 'web' || !data.preferences.reminders) return;
    for (const journey of data.journeys) {
      if (journey.status !== 'active' || journey.arrivalPaused) continue;
      const checkIn = nextCheckIn(journey);
      const due = now >= journey.eta ? journey.eta : now >= checkIn ? checkIn : undefined;
      if (!due) continue;
      const key = dataScope + ':' + journey.id + ':' + due;
      if (!notified.current.has(key)) {
        notified.current.add(key);
        notifyReminder('Open NOVA to update your journey or confirm arrival.');
      }
    }
  }, [now, dataScope, data.journeys, data.preferences.reminders]);
  return null;
}
