export function prepareVoiceAudio(audio: string) {
  const bytes = Uint8Array.from(atob(audio), value => value.charCodeAt(0));
  const uri = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }));
  return { uri, release: () => URL.revokeObjectURL(uri) };
}
