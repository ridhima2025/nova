import { Linking, Platform } from 'react-native';
import type { Point } from './model';

export async function currentLocation(): Promise<Point> {
  throw new Error('Device location is unavailable in this build. You can enter a location manually.');
}
export function watchLocation(_receive: (point: Point) => void, _failure: (message: string) => void): () => void {
  return () => {};
}
export async function enableReminders(): Promise<boolean> { return false; }

export async function composeSms(phone: string, message: string) {
  const separator = Platform.OS === 'ios' ? '&' : '?';
  await Linking.openURL('sms:' + phone + separator + 'body=' + encodeURIComponent(message));
  return 'Messaging handoff requested. Check the recipient and draft in your messaging app before sending.';
}
export function notifyReminder(_message: string) {}
