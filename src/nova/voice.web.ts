type Recognition = {
  processLocally: boolean;
  lang: string;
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
  const engine = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  return engine && 'processLocally' in engine.prototype ? engine : undefined;
}
export function canListen() { return !!recognitionType(); }
const localVoices = () => typeof speechSynthesis === 'undefined' ? [] :
  speechSynthesis.getVoices().filter(voice => voice.localService);
export function canSpeak() { return localVoices().length > 0; }
export function subscribeVoice(change: () => void) {
  if (typeof speechSynthesis === 'undefined') return () => {};
  speechSynthesis.addEventListener('voiceschanged', change);
  return () => speechSynthesis.removeEventListener('voiceschanged', change);
}
export function listen(receive: (text: string) => void, failure: (error: string) => void, lang = 'en-IN') {
  const Engine = recognitionType();
  if (!Engine) { failure('On-device voice input is unavailable in this browser. Type your question.'); return () => {}; }
  const engine = new Engine();
  engine.processLocally = true;
  engine.lang = lang;
  let complete = false;
  function fail(message: string) {
    if (complete) return;
    complete = true;
    failure(message);
  }
  engine.onresult = event => {
    const text = event.results[0]?.[0]?.transcript.trim();
    if (complete || !text) return;
    complete = true;
    receive(text);
  };
  engine.onerror = () => fail('On-device recognition failed. Check microphone permission and your language pack, or type your question.');
  engine.onend = () => fail('No speech was recognized. Try again or type your question.');
  try { engine.start(); } catch { fail('Voice input could not start. Type your question.'); }
  return () => { complete = true; engine.abort(); };
}
export async function speak(text: string) {
  const voices = localVoices();
  const language = /[\u0900-\u097f]/.test(text) ? 'hi' : 'en';
  const voice = voices.find(item => item.lang.toLowerCase().startsWith(language));
  if (!voice) throw new Error('No on-device speech voice is available.');
  speechSynthesis.cancel();
  await new Promise<void>((resolve, reject) => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = voice;
    utterance.onend = () => resolve();
    utterance.onerror = event => {
      if (event.error === 'canceled' || event.error === 'interrupted') resolve();
      else reject(new Error(event.error));
    };
    speechSynthesis.speak(utterance);
  });
}

export async function stopSpeaking() { if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel(); }
