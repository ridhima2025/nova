import * as Location from 'expo-location';
import { Linking, Platform } from 'react-native';
import { smsUri } from './phone-handoff';
import type { Point } from './model';
import { requestReminders } from './notifications';

export async function currentLocation(): Promise<Point> {
  const permission = await Location.requestForegroundPermissionsAsync();
  if (!permission.granted) throw new Error('Location permission was denied. You can enter a location manually.');
  const { coords, timestamp } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
  return { latitude: coords.latitude, longitude: coords.longitude, ...(Number.isFinite(timestamp) && { recordedAt: timestamp }) };
}

export function watchLocation(receive: (point: Point) => void, failure: (message: string) => void) {
  let closed = false;
  let subscription: Location.LocationSubscription | undefined;
  void Location.watchPositionAsync({ accuracy: Location.Accuracy.Balanced, distanceInterval: 25 }, ({ coords, timestamp }) => {
    if (!closed) receive({ latitude: coords.latitude, longitude: coords.longitude, recordedAt: timestamp });
  }, message => { if (!closed) failure(message); }).then(result => {
    if (closed) result.remove();
    else subscription = result;
  }).catch(() => { if (!closed) failure('Foreground location could not update.'); });
  return () => { closed = true; subscription?.remove(); };
}

export async function lookupLocationAddress(point: Point): Promise<string | undefined> {
  if (!(await Location.getForegroundPermissionsAsync()).granted) return undefined;
  const [address] = await Location.reverseGeocodeAsync({ latitude: point.latitude, longitude: point.longitude });
  if (!address) return undefined;
  return [...new Set([address.street, address.district, address.city, address.region, address.country].filter(Boolean))].join(', ') || undefined;
}

export const enableReminders = requestReminders;

export async function composeSms(phone: string, message: string) {
  const separator = Platform.OS === 'ios' ? '&' : '?';
  await Linking.openURL(smsUri(phone, message, separator));
  return 'Messaging app opened. Review the draft and tap Send in your messaging app. NOVA cannot verify sending or delivery.';
}
export async function composeGroupSms(phones: string[], message: string) {
  const sms = await import('expo-sms');
  if (!await sms.isAvailableAsync()) throw new Error('This device has no SMS composer.');
  await sms.sendSMSAsync(phones, message);
  return 'Messaging app opened. NOVA cannot verify sending or delivery.';
}
export function notifyReminder(_message: string) {}
