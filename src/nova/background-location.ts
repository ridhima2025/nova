import { Directory, File, Paths } from 'expo-file-system';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import type { Point } from './model';

const task = 'nova-explicit-journey-location';
type Tracking = { scope: string; journeyId: string; expires: number };
type Sample = { tracking: Tracking; point: Point };
const directory = () => new Directory(Paths.document, 'nova-private');
const file = (name: string) => new File(directory(), name);

function read<T>(name: string): T | undefined {
  const item = file(name);
  if (!item.exists) return undefined;
  try { return JSON.parse(item.textSync()) as T; }
  catch { return undefined; }
}
function write(name: string, value: unknown) {
  directory().create({ idempotent: true });
  const item = file(name);
  if (!item.exists) item.create();
  item.writeSync(JSON.stringify(value));
}
function remove(name: string) {
  const item = file(name);
  if (item.exists) item.delete();
}
const marker = 'background-location.json';
const latest = 'background-location-latest.json';
const matches = (a: Tracking, b: Tracking) => a.scope === b.scope && a.journeyId === b.journeyId && a.expires === b.expires;

export const supportsBackgroundLocation = true;

export async function stopBackgroundLocation(keepLast = false) {
  remove(marker);
  if (!keepLast) remove(latest);
  if (await Location.hasStartedLocationUpdatesAsync(task)) await Location.stopLocationUpdatesAsync(task);
}

TaskManager.defineTask<{ locations: Location.LocationObject[] }>(task, async ({ data, error }) => {
  const tracking = read<Tracking>(marker);
  if (!tracking || tracking.expires <= Date.now()) {
    await stopBackgroundLocation(true).catch(() => {});
    return;
  }
  const sample = error ? undefined : data?.locations.at(-1);
  if (sample) write(latest, { tracking, point: { latitude: sample.coords.latitude, longitude: sample.coords.longitude, ...(Number.isFinite(sample.timestamp) && { recordedAt: sample.timestamp }) } });
});

export async function startBackgroundLocation(scope: string, journeyId: string, expectedArrival: number) {
  if (!await TaskManager.isAvailableAsync()) throw new Error('Background location needs a compatible native development build.');
  if (expectedArrival <= Date.now()) throw new Error('Extend your ETA before starting background location.');
  const current = read<Tracking>(marker);
  if (current && current.expires > Date.now() && (current.scope !== scope || current.journeyId !== journeyId)) {
    throw new Error('Stop background location on the other active journey first.');
  }
  if (!(await Location.requestForegroundPermissionsAsync()).granted) throw new Error('Allow foreground location first.');
  if (!(await Location.requestBackgroundPermissionsAsync()).granted) throw new Error('Background location was not allowed.');
  if (expectedArrival <= Date.now()) throw new Error('Extend your ETA before starting background location.');
  const tracking = { scope, journeyId, expires: Math.min(expectedArrival, Date.now() + 12 * 60 * 60_000) };
  write(marker, tracking);
  try {
    await Location.startLocationUpdatesAsync(task, {
      accuracy: Location.Accuracy.Balanced,
      distanceInterval: 50,
      timeInterval: 30_000,
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        notificationTitle: 'NOVA journey tracking',
        notificationBody: 'Location is being sampled for the journey you enabled.',
      },
    });
  } catch (error) {
    await stopBackgroundLocation().catch(() => {});
    throw error;
  }
}

export function backgroundLocation(scope: string, journeyId: string) {
  const tracking = read<Tracking>(marker);
  if (!tracking || tracking.scope !== scope || tracking.journeyId !== journeyId || tracking.expires <= Date.now()) {
    return { active: false };
  }
  const sample = read<Sample>(latest);
  return { active: true, point: sample && matches(sample.tracking, tracking) ? sample.point : undefined };
}

export function lastBackgroundPoint(scope: string, journeyId: string): Point | undefined {
  const sample = read<Sample>(latest);
  return sample?.tracking.scope === scope && sample.tracking.journeyId === journeyId ? sample.point : undefined;
}

export async function reconcileBackgroundLocation(scope: string, activeJourneys: string[]) {
  const tracking = read<Tracking>(marker);
  const sample = read<Sample>(latest);
  const keepLast = !!sample && sample.tracking.scope === scope && activeJourneys.includes(sample.tracking.journeyId);
  if (!tracking || tracking.scope !== scope || tracking.expires <= Date.now() || !activeJourneys.includes(tracking.journeyId)) {
    await stopBackgroundLocation(keepLast);
  }
}
