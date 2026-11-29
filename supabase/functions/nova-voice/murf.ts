const host = 'https://in.api.murf.ai';

export function wavInfo(buffer: Uint8Array) {
  if (buffer.length < 44) return;
  const read = (offset: number) => String.fromCharCode(...buffer.subarray(offset, offset + 4));
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  if (read(0) !== 'RIFF' || read(8) !== 'WAVE' || read(12) !== 'fmt ' || read(36) !== 'data' ||
      view.getUint32(4, true) !== buffer.length - 8 || view.getUint32(16, true) !== 16 ||
      view.getUint16(20, true) !== 1 || view.getUint16(22, true) !== 1 ||
      view.getUint16(32, true) !== 2 || view.getUint16(34, true) !== 16) return;
  const rate = view.getUint32(24, true);
  const size = view.getUint32(40, true);
  if (![8000, 12000, 16000, 22050, 24000, 32000, 44100, 48000].includes(rate) || size !== buffer.length - 44 ||
      size % 2 !== 0 || view.getUint32(28, true) !== rate * 2) return;
  const duration = size / (rate * 2);
  return duration >= 0.25 && duration <= 8 ? { seconds: Math.ceil(duration) } : undefined;
}

export function murfRequest(kind: 'speech' | 'recognition', input: string | Uint8Array, language: string, key: string, transport = fetch, telephone = false, cancellation?: AbortSignal) {
  const timeout = AbortSignal.timeout(12000);
  const signal = cancellation ? AbortSignal.any([timeout, cancellation]) : timeout;
  const options = { method: 'POST', redirect: 'error' as const, signal };
  if (kind === 'speech' && typeof input === 'string') {
    return transport(host + '/v1/speech/stream', {
      ...options, headers: { 'api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'falcon-2.1', voiceId: 'Pooja', format: telephone ? 'PCM' : 'MP3', sampleRate: telephone ? 8000 : 24000,
        text: input, ...(language === 'hi' ? { locale: 'hi-IN' } : {}) }),
    });
  }
  if (typeof input === 'string') throw new Error('Audio required');
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(input).buffer], { type: 'audio/wav' }), 'turn.wav');
  form.append('model', 'finch_indic_1.0');
  form.append('language_code', language === 'en' ? 'en_IN' : language === 'hi' ? 'hi' : 'auto');
  form.append('timestamps_granularity', 'none');
  return transport(host + '/v1/transcription/speech-to-text', {
    ...options, headers: { 'api-key': key }, body: form,
  });
}
