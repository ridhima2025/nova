import { smsUri } from './phone-handoff';
import type { Point } from './model';

export async function currentLocation(): Promise<Point> {
  if (!navigator.geolocation) throw new Error('Location is unavailable in this browser.');
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords, timestamp }) => resolve({ latitude: coords.latitude, longitude: coords.longitude, recordedAt: timestamp }),
      error => reject(new Error(error.code === 1 ? 'Location permission was denied.' : 'Location could not be retrieved.')),
      { timeout: 12000, maximumAge: 10000 },
    );
  });
}
export function watchLocation(receive: (point: Point) => void, failure: (message: string) => void) {
  if (!navigator.geolocation) { failure('Location is unavailable.'); return () => {}; }
  const subscription = navigator.geolocation.watchPosition(
    ({ coords, timestamp }) => receive({ latitude: coords.latitude, longitude: coords.longitude, recordedAt: timestamp }),
    () => failure('Foreground location could not update.'),
    { maximumAge: 10000, timeout: 15000 },
  );
  return () => navigator.geolocation.clearWatch(subscription);
}
export async function enableReminders() {
  return typeof Notification !== 'undefined' && await Notification.requestPermission() === 'granted';
}
export async function composeSms(phone: string, message: string): Promise<string> {
  window.location.href = smsUri(phone, message);
  return 'Messaging handoff requested. NOVA cannot verify whether the messaging app opened or the SMS was sent or delivered. If no app opens, copy the draft to your messaging app.';
}
export function notifyReminder(message: string) {
  if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    try { new Notification('NOVA check-in', { body: message }); }
    catch { /* The in-app reminder remains available. */ }
  }
}

export async function lookupLocationAddress(_point: Point): Promise<string | undefined> { return undefined; }

export async function composeGroupSms(_phones: string[], _message: string): Promise<string> {
  throw new Error('Use one contact at a time on web.');
}
