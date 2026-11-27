type Recognition = {
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
};
function recognitionType() {
  if (typeof window === 'undefined') return undefined;
  const browser = window as Window & {
    SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition;
  };
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
}
export function canListen() { return !!recognitionType(); }
export function canSpeak() { return typeof speechSynthesis !== 'undefined'; }
export function listen(receive: (text: string) => void, failure: (error: string) => void) {
  const Engine = recognitionType();
  if (!Engine) { failure('Voice input is unavailable in this browser.'); return () => {}; }
  const engine = new Engine();
  let complete = false;
  engine.onresult = event => { complete = true; receive(event.results[0][0].transcript); };
  engine.onerror = () => { complete = true; failure('Speech could not be recognised. Check microphone permission or type your question.'); };
  engine.onend = () => { if (!complete) failure('No speech was recognised.'); };
  try { engine.start(); } catch { failure('Voice input could not start.'); }
  return () => { complete = true; engine.abort(); };
}
export function speak(text: string) {
  if (!canSpeak()) throw new Error('Spoken responses are unavailable in this browser.');
  speechSynthesis.cancel();
  speechSynthesis.speak(new SpeechSynthesisUtterance(text));
}
