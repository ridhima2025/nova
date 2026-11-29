import { File, Paths } from 'expo-file-system';
import { randomUUID } from 'expo-crypto';

export function prepareVoiceAudio(audio: string) {
  const file = new File(Paths.cache, 'nova-voice-' + randomUUID() + '.mp3');
  file.create();
  try { file.write(audio, { encoding: 'base64' }); }
  catch (error) { file.delete(); throw error; }
  return { uri: file.uri, release: () => { if (file.exists) file.delete(); } };
}
