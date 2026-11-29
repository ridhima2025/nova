import type { Point } from './model';
export const supportsBackgroundLocation = false;
export async function stopBackgroundLocation() {}
export async function startBackgroundLocation(_scope: string, _journeyId: string, _expected: number) {
  throw new Error('Background location requires a native development build.');
}
export function backgroundLocation(_scope: string, _journeyId: string): { active: boolean; point?: Point } {
  return { active: false };
}
export async function reconcileBackgroundLocation(_scope: string, _activeJourneys: string[]) {}

export function lastBackgroundPoint(_scope: string, _journeyId: string): Point | undefined { return undefined; }
