import { phoneNumber, type Data, type Journey } from '../model';

export type EmergencyMonitorStatus = { revision: number; workerActive?: boolean; state: 'active' | 'paused' | 'missed' | 'completed' | 'cancelled' };
export type EmergencyAlert = {
  id: string; title: string; message: string; missed_at: string; resolved_at: string | null;
  attempts?: Record<string, number>;
  point?: { latitude: number; longitude: number; recordedAt: string }; journey_id?: string;
};

export function newCloudMonitor(): NonNullable<Journey['cloudMonitor']> {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  return { revision: 1, timezone, shareLocation: false, message: '' };
}

export function emergencyPayload(journey: Journey, data: Data) {
  const monitor = journey.cloudMonitor;
  if (!monitor) return undefined;
  const point = monitor.shareLocation ? monitor.point : undefined;
  return {
    id: journey.id, revision: monitor.revision, eta: new Date(journey.eta).toISOString(), grace: journey.graceMinutes ?? 5,
    timezone: monitor.timezone, title: journey.destination.trim().slice(0, 180),
    state: monitor.disabled ? 'cancelled' : journey.status === 'active' && journey.arrivalPaused ? 'paused' : journey.status,
    message: monitor.message, shareLocation: monitor.shareLocation,
    recipients: data.contacts.filter(contact => journey.contactIds.includes(contact.id)).slice(0, 8)
      .map(contact => ({ id: contact.id, phone: phoneNumber(contact.phone) })),
    point: point?.recordedAt ? { latitude: point.latitude, longitude: point.longitude,
      recordedAt: new Date(point.recordedAt).toISOString() } : undefined,
  };
}

export function emergencyRevision(previous: Data, next: Data): Data {
  if (!next.journeys.some(item => item.cloudMonitor)) return next;
  return { ...next, journeys: next.journeys.map(item => {
    const old = previous.journeys.find(journey => journey.id === item.id);
    const monitor = item.cloudMonitor;
    if (!old?.cloudMonitor || !monitor ||
        JSON.stringify(emergencyPayload(old, previous)) === JSON.stringify(emergencyPayload(item, next))) return item;
    return { ...item, cloudMonitor: { ...monitor, revision: old.cloudMonitor.revision + 1 } };
  }) };
}
