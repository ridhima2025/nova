export type Preferences = {
  reminders: boolean;
  locationSharing: boolean;
  escalation: 'warn' | 'offer-sos';
  interval: number;
  emergencyNumber: string;
};
export type Profile = { name: string; phone: string; country: string; photo?: string };
export type Contact = { id: string; name: string; phone: string; primary: boolean };
export type Point = { latitude: number; longitude: number; recordedAt?: number; address?: string };
export type Journey = {
  id: string;
  origin: string;
  destination: string;
  note: string;
  contactIds: string[];
  startedAt: number;
  eta: number;
  interval: number;
  checkIns: number[];
  status: 'active' | 'completed' | 'cancelled';
  graceMinutes?: number;
  cloudMonitor?: { revision: number; message: string; timezone: string; shareLocation: boolean; point?: Point; disabled?: boolean };
  arrivalPaused?: boolean;
  missedAt?: number;
  escalationHandoffs?: { deadline: number; keys: string[] };
  arrivalResponse?: 'confirmed' | 'false-alarm';
  endedAt?: number;
  location?: Point;
};
export type Trip = {
  id: string; destination: string; country: string; departure: string; returnDate: string;
  accommodation: string; transport: string; itinerary: string; addresses: string;
};
export type ChecklistItem = { id: string; text: string; done: boolean };
export type SavedInfo = { id: string; title: string; kind: string; value: string; file?: string; reviewDate?: string };
export type Media = { id: string; kind: 'photo' | 'video' | 'audio'; file: string; createdAt: number };
export type Post = {
  id: string; author: string; text: string; photo?: string; support: boolean; createdAt: number;
  liked: boolean; reported: boolean; comments: { id: string; text: string }[];
};
export type AssistantAction = 'sos' | 'journey' | 'journey-status' | 'places' | 'contacts' | 'trips' | 'checklist';
export type Message = { id: string; role: 'you' | 'nova'; text: string; action?: AssistantAction };
export type Data = {
  version: 1; emergencyPushToken?: string; profile: Profile | null; preferences: Preferences; contacts: Contact[];
  journeys: Journey[]; trips: Trip[]; checklist: ChecklistItem[]; saved: SavedInfo[];
  media: Media[]; posts: Post[]; blockedAuthors: string[]; messages: Message[];
};

export const defaults: Preferences = {
  reminders: true, locationSharing: false, escalation: 'warn', interval: 15, emergencyNumber: '',
};
export const countries = ['India', 'United States', 'United Kingdom', 'Canada', 'Australia', 'Other'];
export const emergencyDirectory: Record<string, { phone: string; source: string }> = {
  India: { phone: '112', source: 'https://www.mha.gov.in/emergency-response-support-system-erss' },
};

export function emptyData(): Data {
  return {
    version: 1, profile: null, preferences: defaults, contacts: [], journeys: [], trips: [],
    checklist: ['Passport', 'Visa', 'Tickets', 'Identity documents', 'Accommodation',
      'Travel insurance', 'Emergency contacts', 'Medicines and essentials'].map((text, i) => ({
      id: 'default-' + i, text, done: false,
    })),
    saved: [], media: [], posts: [], blockedAuthors: [], messages: [],
  };
}

export function id() {
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
}

export function phoneNumber(value: string) {
  return value.trim().replace(/[ ().-]/g, '');
}

export function validPhone(value: string) {
  return /^\+?[0-9]{7,15}$/.test(phoneNumber(value));
}

export function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(+date) && date.toISOString().slice(0, 10) === value;
}

export function nextCheckIn(journey: Journey) {
  return (journey.checkIns.at(-1) ?? journey.startedAt) + journey.interval * 60_000;
}

export function arrivalDeadline(journey: Journey) {
  return journey.eta + (journey.graceMinutes ?? 5) * 60_000;
}

export function journeyStatus(journey: Journey, now = Date.now()) {
  if (journey.status !== 'active') return journey.status;
  if (journey.arrivalPaused) return 'paused';
  if (journey.missedAt || now >= arrivalDeadline(journey)) return 'missed';
  return now >= journey.eta ? 'overdue' : 'active';
}

export function markMissed(journey: Journey, now: number): Journey {
  return !journey.missedAt && journeyStatus(journey, now) === 'missed'
    ? { ...journey, missedAt: arrivalDeadline(journey) } : journey;
}

export function setArrivalPaused(journey: Journey, paused: boolean, now: number): Journey {
  if (journey.status !== 'active' || (!paused && journey.eta <= now)) return journey;
  return { ...journey, arrivalPaused: paused };
}

export function latestJourneyPoint(saved?: Point, sample?: Point) {
  if (!sample || (saved?.recordedAt ?? 0) > (sample.recordedAt ?? 0) ||
      (saved && sample.recordedAt === saved.recordedAt &&
        sample.latitude === saved.latitude && sample.longitude === saved.longitude && (!sample.address || sample.address === saved.address))) return saved;
  return sample;
}

export function missedArrivalMessage(journey: Journey, name?: string, point = journey.location) {
  const lines = [
    name?.trim() ? 'This is ' + name.trim() + '.' : 'This is a NOVA journey update.',
    'Missed arrival: I have not confirmed my arrival. Please check in with me.',
    'Journey: ' + journey.origin + ' → ' + journey.destination + '.',
    'Expected arrival: ' + new Date(journey.eta).toLocaleString() + '.',
  ];
  if (point) {
    lines.push('Last known location' + (point.recordedAt ? ' (' + new Date(point.recordedAt).toLocaleString() + ')' : ' (time unavailable)') +
      ': ' + [point.address, mapSearch(point.latitude + ',' + point.longitude)].filter(Boolean).join(' · '));
  } else lines.push('Last known location unavailable.');
  return lines.join('\n');
}

export function pointLabel(point: Point) {
  return point.latitude.toFixed(5) + ', ' + point.longitude.toFixed(5);
}

export function mapSearch(query: string) {
  return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(query);
}

export function formatEmergencyLocation(point: Point) {
  const when = point.recordedAt ? ' (' + new Date(point.recordedAt).toLocaleString() + ')' : '';
  return 'Shared location' + when + ': ' +
    [point.address, mapSearch(point.latitude + ',' + point.longitude)].filter(Boolean).join(' · ');
}

export function emergencyMessage(point?: Point, journey?: Journey) {
  const lines = ['I need help. Please contact me as soon as you can.'];
  if (journey) lines.push('Journey: ' + journey.origin + ' → ' + journey.destination + '.');
  if (point) lines.push(formatEmergencyLocation(point));
  return lines.join('\n');
}

export function validJourneyTiming(etaMinutes: number, checkInMinutes: number) {
  return Number.isInteger(etaMinutes) && etaMinutes >= 1 && etaMinutes <= 1440 &&
    Number.isInteger(checkInMinutes) && checkInMinutes >= 1 && checkInMinutes <= 180;
}

export function recordCheckIn(journey: Journey, now: number, location?: Point): Journey {
  if (journey.status !== 'active') return journey;
  return { ...journey, location: latestJourneyPoint(journey.location, location), checkIns: [...journey.checkIns, now] };
}

export function extendJourney(journey: Journey, now: number): Journey {
  if (journey.status !== 'active') return journey;
  return { ...journey, eta: Math.max(now, journey.eta) + 15 * 60_000, missedAt: undefined };
}

export function endJourney(journey: Journey, status: 'completed' | 'cancelled', now: number, location?: Point, response: 'confirmed' | 'false-alarm' = 'confirmed'): Journey {
  if (journey.status !== 'active') return journey;
  return { ...journey, status, arrivalResponse: status === 'completed' ? response : undefined, endedAt: now, location: latestJourneyPoint(journey.location, location) };
}
