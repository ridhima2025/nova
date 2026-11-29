import type { Journey } from './model';

export async function scheduleJourneyReminders(_journeys: Journey[], _enabled: boolean, _scope: string): Promise<string | undefined> { return undefined; }
export function listenForJourneyReminder(_open: (scope: string, journeyId: string, missedDeadline?: number) => void, _openAlert?: (id: string) => void) { return () => {}; }
export async function allowExactArrivalAlerts() { return false; }
