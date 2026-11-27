export function canListen() { return false; }
export function canSpeak() { return false; }
export function listen(_receive: (text: string) => void, failure: (error: string) => void) {
  failure('Voice input is unavailable in this build.');
  return () => {};
}
export function speak(_text: string) {
  throw new Error('Spoken responses are unavailable in this build.');
}
