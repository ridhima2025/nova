export type Preferences = {
  reminders: boolean;
  locationSharing: boolean;
  escalation: 'warn' | 'offer-sos';
  interval: number;
  emergencyNumber: string;
};
export type Profile = { name: string; phone: string; country: string; photo?: string };
export type Contact = { id: string; name: string; phone: string; primary: boolean };
export type Point = { latitude: number; longitude: number };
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
  endedAt?: number;
  location?: Point;
};
export type Trip = {
  id: string; destination: string; country: string; departure: string; returnDate: string;
  accommodation: string; transport: string; itinerary: string; addresses: string;
};
export type ChecklistItem = { id: string; text: string; done: boolean };
export type SavedInfo = { id: string; title: string; kind: string; value: string; file?: string };
export type Media = { id: string; kind: 'photo' | 'video' | 'audio'; file: string; createdAt: number };
export type Post = {
  id: string; author: string; text: string; photo?: string; support: boolean; createdAt: number;
  liked: boolean; reported: boolean; comments: { id: string; text: string }[];
};
export type AssistantAction = 'sos' | 'journey' | 'places' | 'contacts' | 'trips' | 'checklist';
export type Message = { id: string; role: 'you' | 'nova'; text: string; action?: AssistantAction };
export type Data = {
  version: 1; profile: Profile | null; preferences: Preferences; contacts: Contact[];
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

export function journeyStatus(journey: Journey, now = Date.now()) {
  return journey.status === 'active' && now >= journey.eta ? 'overdue' : journey.status;
}

export function pointLabel(point: Point) {
  return point.latitude.toFixed(5) + ', ' + point.longitude.toFixed(5);
}

export function mapSearch(query: string) {
  return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(query);
}

export function emergencyMessage(point?: Point, journey?: Journey) {
  const lines = ['I need help. Please contact me as soon as you can.'];
  if (journey) lines.push('Journey: ' + journey.origin + ' → ' + journey.destination + '.');
  if (point) lines.push('Location: ' + mapSearch(pointLabel(point)));
  return lines.join('\n');
}

export function validJourneyTiming(etaMinutes: number, checkInMinutes: number) {
  return Number.isInteger(etaMinutes) && etaMinutes >= 1 && etaMinutes <= 1440 &&
    Number.isInteger(checkInMinutes) && checkInMinutes >= 1 && checkInMinutes <= 180;
}

export function recordCheckIn(journey: Journey, now: number, location?: Point): Journey {
  if (journey.status !== 'active') return journey;
  return { ...journey, location: location ?? journey.location, checkIns: [...journey.checkIns, now] };
}

export function extendJourney(journey: Journey, now: number): Journey {
  if (journey.status !== 'active') return journey;
  return { ...journey, eta: Math.max(now, journey.eta) + 15 * 60_000 };
}

export function endJourney(journey: Journey, status: 'completed' | 'cancelled', now: number, location?: Point): Journey {
  if (journey.status !== 'active') return journey;
  return { ...journey, status, endedAt: now, location: location ?? journey.location };
}
