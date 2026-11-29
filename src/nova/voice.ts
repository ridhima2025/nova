import { requireOptionalNativeModule } from 'expo';
import * as Speech from 'expo-speech';
import type { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';
import { Platform } from 'react-native';

const recognition = requireOptionalNativeModule<typeof ExpoSpeechRecognitionModule>('ExpoSpeechRecognition');
export const subscribeVoice = () => () => {};

export function canListen() {
  // The recognition module uses Android's dedicated on-device service starting at API 33.
  if (Platform.OS === 'android' && Platform.Version < 33) return false;
  return recognition?.supportsOnDeviceRecognition() === true;
}

export function canSpeak() { return true; }

export function listen(receive: (text: string) => void, failure: (error: string) => void, lang = 'en-IN') {
  if (!recognition || !canListen()) {
    failure('On-device voice input is unavailable. Type your question.');
    return () => {};
  }
  const systemLocale = Intl.DateTimeFormat().resolvedOptions().locale;
  if (Platform.OS === 'ios' && systemLocale.split('-')[0] !== lang.split('-')[0]) {
    failure('Use the device’s speech language or type your question.');
    return () => {};
  }
  const engine = recognition;
  const subscriptions: { remove(): void }[] = [];
  let closed = false;
  let started = false;

  function close() {
    if (closed) return;
    closed = true;
    for (const subscription of subscriptions) subscription.remove();
    if (started) { try { engine.abort(); } catch { /* The native recognizer may have already stopped. */ } }
  }

  function fail(message: string) {
    if (closed) return;
    close();
    failure(message);
  }

  void (async () => {
    try {
      const permission = await engine.requestMicrophonePermissionsAsync();
      if (!permission.granted) {
        fail(permission.canAskAgain === false ? 'Microphone access is blocked. Enable it in device settings or type your question.' :
          'Microphone permission was denied. Type your question.');
        return;
      }
      if (closed) return;
      subscriptions.push(
        engine.addListener('result', event => {
          const text = event.results[0]?.transcript.trim();
          if (!closed && event.isFinal && text) { close(); receive(text); }
        }),
        engine.addListener('error', event => fail(event.error === 'no-speech' ? 'No speech was recognized.' : ['language-not-supported', 'language-unavailable'].includes(event.error)
          ? 'This speech language is unavailable offline. Install its device language pack, switch languages or type your question.'
          : 'On-device recognition failed. Check your microphone and offline speech settings, or type your question.')),
        engine.addListener('end', () => fail('No speech was recognized. Try again or type your question.')),
      );
      started = true;
      engine.start({ lang: Platform.OS === 'ios' ? systemLocale : lang, requiresOnDeviceRecognition: true, interimResults: false, continuous: false });
    } catch {
      fail('On-device voice input could not start. Type your question.');
    }
  })();
  return close;
}

export async function speak(text: string) {
  await Speech.stop();
  await new Promise<void>((resolve, reject) => {
    Speech.speak(text, { language: /[\u0900-\u097f]/.test(text) ? 'hi-IN' : 'en-IN', onDone: resolve, onStopped: resolve, onError: reject });
  });
}

export async function stopSpeaking() { await Speech.stop(); }
