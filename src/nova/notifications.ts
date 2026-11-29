import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';
import { arrivalDeadline, nextCheckIn, type Journey } from './model';

const prefix = 'nova-journey:';
const channel = 'journey-check-ins';
const category = 'nova-arrival';
const escalationCategory = 'nova-missed-arrival';
const escalationChannel = 'nova-missed-arrival';
const reviewAction = 'nova-review-escalation';
const openAction = 'nova-open-arrival';
let updates = Promise.resolve();
type Reminder = 'check-in' | 'arrival' | 'missed';
const messages: Record<Reminder, string> = {
  'check-in': 'Open NOVA to complete your safety check-in.',
  arrival: 'Have you reached safely? Confirm your arrival.',
  missed: 'Arrival still unconfirmed. Review an emergency SMS or open the dialler.',
};

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false,
  }),
});

async function ensureChannel() {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(channel, {
      name: 'Journey check-ins', importance: AndroidImportance.DEFAULT,
    });
    await Notifications.setNotificationChannelAsync(escalationChannel, {
      name: 'Missed arrivals', importance: AndroidImportance.HIGH,
    });
  }
}

export async function requestReminders() {
  await ensureChannel();
  return (await Notifications.requestPermissionsAsync()).granted;
}

export async function allowExactArrivalAlerts() {
  return (await Notifications.requestExactAlarmPermissionsAsync()).granted;
}

export function listenForJourneyReminder(open: (scope: string, journeyId: string, missedDeadline?: number) => void, openAlert?: (id: string) => void) {
  let active = true;
  const handled = new Set<string>();
  const handle = (response: Notifications.NotificationResponse | null) => {
    if (!active || !response ||
        ![Notifications.DEFAULT_ACTION_IDENTIFIER, openAction, reviewAction].includes(response.actionIdentifier)) return;
    const { identifier, content } = response.notification.request;
    const { scope, journeyId, missedDeadline, novaAlert } = content.data ?? {};
    if (typeof novaAlert === 'string' && /^[a-f0-9-]{36}$/i.test(novaAlert) && openAlert) {
      if (handled.has(identifier)) return;
      handled.add(identifier);
      Notifications.clearLastNotificationResponse();
      openAlert(novaAlert);
      return;
    }
    if (!identifier.startsWith(prefix) || typeof scope !== 'string' || typeof journeyId !== 'string') return;
    if (handled.has(identifier)) return;
    handled.add(identifier);
    Notifications.clearLastNotificationResponse();
    open(scope, journeyId, typeof missedDeadline === 'number' ? missedDeadline : undefined);
  };
  const subscription = Notifications.addNotificationResponseReceivedListener(handle);
  handle(Notifications.getLastNotificationResponse());
  return () => { active = false; subscription.remove(); };
}

export function scheduleJourneyReminders(journeys: Journey[], enabled: boolean, scope: string) {
  const task = updates.then(async () => {
    const granted = enabled && (await Notifications.getPermissionsAsync()).granted;
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    const desired = new Map<string, { at: number; kind: Reminder; journeyId: string }>();
    const now = Date.now();
    const precise = Platform.OS !== 'android' || !granted || (await Notifications.getExactAlarmPermissionsAsync()).granted;
    const delivery = precise ? 'precise' : 'approximate';
    if (granted) {
      for (const journey of journeys) {
        if (journey.status !== 'active' || journey.arrivalPaused) continue;
        const reminders: [number, Reminder][] = [
          [nextCheckIn(journey), 'check-in'], [journey.eta, 'arrival'], [arrivalDeadline(journey), 'missed'],
        ];
        for (const [at, kind] of reminders) {
          if (at > now) desired.set(prefix + scope + ':' + journey.id + ':' + kind + ':' + at + ':' + delivery + (kind === 'missed' ? ':escalate' : ''), { at, kind, journeyId: journey.id });
        }
      }
    }
    const existing = new Set(scheduled.map(item => item.identifier));
    const cancelled = [...existing].filter(identifier => identifier.startsWith(prefix) && !desired.has(identifier));
    await Promise.all(cancelled.map(identifier => Notifications.cancelScheduledNotificationAsync(identifier)));
    if (!desired.size) return enabled && !granted ? 'Allow device notifications to receive journey alerts.' : undefined;
    await ensureChannel();
    await Notifications.setNotificationCategoryAsync(category, [
      { identifier: openAction, buttonTitle: 'Open NOVA', options: { opensAppToForeground: true } },
    ]);
    await Notifications.setNotificationCategoryAsync(escalationCategory, [
      { identifier: reviewAction, buttonTitle: 'Review emergency options', options: { opensAppToForeground: true } },
    ]);
    // Schedule the earliest alerts first in case the OS limits pending notifications.
    for (const [identifier, { at, kind, journeyId }] of [...desired].sort((a, b) => a[1].at - b[1].at)) {
      if (existing.has(identifier) || at <= Date.now()) continue;
      await Notifications.scheduleNotificationAsync({
        identifier,
        content: {
          title: kind === 'missed' ? 'NOVA · Missed arrival' : 'NOVA', body: messages[kind],
          categoryIdentifier: kind === 'missed' ? escalationCategory : category,
          data: { scope, journeyId, ...(kind === 'missed' ? { missedDeadline: at } : {}) },
        },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at,
          channelId: kind === 'missed' ? escalationChannel : channel },
      });
    }
    if (!precise) {
      return 'Android may delay alerts. Allow exact alarms if you want more precise reminders.';
    }
  });
  updates = task.then(() => {}, () => {});
  return task;
}
