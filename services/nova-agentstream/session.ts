import { assessVoiceTurn, pcmWav, voiceBase64, voiceTurnLanguage, type VoiceCheck, type VoiceLanguage } from '../../src/nova/voice-agent.ts';

type Purpose = 'owner' | 'contact' | 'test';
type Outcome = 'reported_safe' | 'help' | 'unresolved' | 'notice_played';
type Socket = Pick<WebSocket, 'readyState' | 'send' | 'close' | 'onmessage' | 'onclose' | 'onerror'>;
type VoiceServices = {
  account: string;
  contactAllowed: (signal: AbortSignal) => Promise<boolean>;
  authorize: (providerId: string, signal: AbortSignal) => Promise<Purpose | null>;
  speech: (text: string, signal: AbortSignal, language: VoiceLanguage) => Promise<ReadableStream<Uint8Array>>;
  recognize: (wav: Uint8Array, seconds: number, signal: AbortSignal) => Promise<string>;
  outcome: (value: Outcome) => Promise<void>;
};
type Timing = { deadlineMs: number; turnMs: number; silenceMs: number };
const defaultTiming = { deadlineMs: 58000, turnMs: 6500, silenceMs: 850 };
const frameSize = 3200;
const bytesPerSecond = 16000;
const maxTurn = bytesPerSecond * 7;
const maxOutput = bytesPerSecond * 20;
const validSid = /^[A-Za-z0-9_-]{1,100}$/;

function audible(pcm: Uint8Array) {
  const samples = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let voiced = 0;
  for (let i = 0; i < samples.byteLength; i += 2) {
    if (Math.abs(samples.getInt16(i, true)) >= 350) voiced++;
  }
  return voiced >= samples.byteLength / 40;
}

export function attachSession(socket: Socket, services: VoiceServices, timing = defaultTiming) {
  const abort = new AbortController();
  let sid = '';
  let phase: 'start' | 'busy' | 'playing' | 'listening' | 'closed' = 'start';
  let next: 'listen' | 'close' | 'notice' = 'listen';
  let mark = '';
  let check: VoiceCheck = { attempts: 0, awaitingConfirmation: false };
  let language: VoiceLanguage = 'en';
  let purpose: Purpose | null = null;
  let frames: Uint8Array[] = [];
  let size = 0;
  let voicedFrames = 0;
  let turnTimer: ReturnType<typeof setTimeout> | undefined;
  let silenceTimer: ReturnType<typeof setTimeout> | undefined;
  const deadline = setTimeout(finish, timing.deadlineMs);

  function finish() {
    if (phase === 'closed') return;
    phase = 'closed';
    abort.abort();
    clearTimeout(deadline);
    clearTimeout(turnTimer);
    clearTimeout(silenceTimer);
    frames = [];
    if (socket.readyState === WebSocket.OPEN) socket.close();
  }

  function send(event: string, detail: object) {
    abort.signal.throwIfAborted();
    socket.send(JSON.stringify({ event, stream_sid: sid, ...detail }));
  }

  async function say(text: string, afterward: typeof next) {
    phase = 'busy';
    if (purpose === 'contact' && !await services.contactAllowed(abort.signal)) return finish();
    const reader = (await services.speech(text, abort.signal, language)).getReader();
    const frame = new Uint8Array(frameSize);
    let used = 0;
    let total = 0;
    try {
      for (;;) {
        abort.signal.throwIfAborted();
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxOutput) throw new Error('Voice output exceeded its limit');
        for (let offset = 0; offset < value.length;) {
          const count = Math.min(frameSize - used, value.length - offset);
          frame.set(value.subarray(offset, offset + count), used);
          used += count;
          offset += count;
          if (used === frameSize) {
            send('media', { media: { payload: voiceBase64(frame) } });
            used = 0;
          }
        }
      }
      if (total < 320 || total % 2 !== 0) throw new Error('Invalid PCM output');
      if (used) {
        frame.fill(0, used);
        send('media', { media: { payload: voiceBase64(frame) } });
      }
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
    next = afterward;
    mark = crypto.randomUUID();
    phase = 'playing';
    send('mark', { mark: { name: mark } });
  }

  async function processTurn() {
    if (phase !== 'listening') return;
    phase = 'busy';
    clearTimeout(turnTimer);
    clearTimeout(silenceTimer);
    let text = '';
    if (purpose === 'contact' && !await services.contactAllowed(abort.signal)) return finish();
    try {
      if (voicedFrames >= 2 && size >= 4000) {
        text = await services.recognize(pcmWav(frames, 8000), Math.ceil(size / bytesPerSecond), abort.signal);
      }
    } catch {
      abort.signal.throwIfAborted();
      if (purpose !== 'contact') await services.outcome('unresolved');
      return finish();
    }
    frames = [];
    abort.signal.throwIfAborted();
    language = voiceTurnLanguage(text) ?? language;
    const hindi = language !== 'en';
    if (purpose === 'contact') {
      check = { ...check, attempts: check.attempts + 1 };
      if (/\b(repeat|again|dobara)\b|दोबारा|फिर से/u.test(text.toLowerCase()) && check.attempts < 3) {
        return say(hindi ? 'नोवा को यात्रा के आगमन की पुष्टि नहीं मिली। निजी जानकारी नोवा ऐप में देखें।' :
          'NOVA could not confirm a journey arrival. Open Emergency alerts in NOVA for private details.', 'listen');
      }
      if (/\b(what|details|where|location|help|contact|kya|kahan|madad)\b|क्या|कहाँ|मदद/u.test(text.toLowerCase())) {
        return say(hindi ? 'नोवा ऐप में आपात अलर्ट खोलें और अपने संपर्क से बात करने की कोशिश करें।' :
          'Open Emergency alerts in NOVA and try reaching your trusted contact directly. NOVA has not verified their safety.', 'close');
      }
      return say(hindi ? 'निजी जानकारी के लिए नोवा ऐप में आपात अलर्ट खोलें।' :
        'For private details, open Emergency alerts in NOVA.', 'close');
    }
    check = assessVoiceTurn(text, check);
    const value = check.outcome === 'needs_help' ? 'help' : check.outcome === 'safe_confirmed' ? 'reported_safe' :
      check.attempts >= 3 ? 'unresolved' : undefined;
    if (value) {
      await services.outcome(value);
      abort.signal.throwIfAborted();
      return say(value === 'reported_safe'
        ? (hindi ? 'धन्यवाद। आगमन की पुष्टि के लिए नोवा ऐप खोलें।' : 'Thank you. Open NOVA to confirm your arrival.')
        : (hindi ? 'आपका अलर्ट खुला है। सहायता के विकल्प नोवा ऐप में देखें।' :
          'Your alert remains open. Open NOVA to review your safety options.'), 'close');
    }
    return say(check.outcome === 'safe_candidate'
      ? (hindi ? 'कृपया दोबारा कहें: मैं सुरक्षित पहुँच गई हूँ।' : 'Please repeat: I arrived safely.')
      : (hindi ? 'पुष्टि नहीं हुई। कहें: मैं सुरक्षित पहुँच गई हूँ, या मुझे मदद चाहिए।' :
        'I could not confirm that. Say I arrived safely, or say I need help.'), 'listen');
  }

  function acceptAudio(payload: unknown) {
    if (typeof payload !== 'string' || !payload.length || payload.length > 134000) return;
    const bytes = Uint8Array.from(atob(payload), byte => byte.charCodeAt(0));
    if (bytes.length % 2 || size + bytes.length > maxTurn) return;
    frames.push(bytes);
    size += bytes.length;
    if (audible(bytes)) {
      voicedFrames++;
      clearTimeout(silenceTimer);
      silenceTimer = setTimeout(() => void processTurn().catch(finish), timing.silenceMs);
    }
  }

  socket.onmessage = async ({ data }) => {
    try {
      if (phase === 'closed') return;
      if (typeof data !== 'string' || data.length > 160000) return finish();
      const event = JSON.parse(data);
      if (event.event === 'stop') return finish();
      if (phase === 'start' && event.event === 'start') {
        phase = 'busy';
        const start = event.start;
        if (start?.account_sid !== services.account || typeof start.stream_sid !== 'string' ||
            !validSid.test(start.stream_sid) || typeof start.call_sid !== 'string' || !validSid.test(start.call_sid) ||
            start.media_format?.encoding !== 'audio/x-raw' || Number(start.media_format.sample_rate) !== 8000 ||
            Number(start.media_format.bit_rate) !== 16) return finish();
        sid = start.stream_sid;
        purpose = await services.authorize(start.call_sid, abort.signal);
        if (!purpose || abort.signal.aborted) return finish();
        return await say(purpose === 'contact' ? 'This is NOVA. A trusted contact has an unresolved journey alert. Say repeat or ask what you can do.' :
          purpose === 'test' ? 'This is NOVA. This is your requested test call. Say I arrived safely, or I need help.' :
          'This is NOVA calling about your journey. You can speak English or Hindi. Say I arrived safely, or I need help.', purpose === 'contact' ? 'notice' : 'listen');
      }
      if (!sid || event.stream_sid !== sid) return;
      if (phase === 'playing' && event.event === 'mark' && event.mark?.name === mark) {
        if (next === 'notice') { phase = 'busy'; await services.outcome('notice_played'); }
        if (next === 'close') return finish();
        phase = 'listening';
        frames = [];
        size = 0;
        voicedFrames = 0;
        turnTimer = setTimeout(() => void processTurn().catch(finish), timing.turnMs);
      }
      if (phase === 'listening' && event.event === 'media') acceptAudio(event.media?.payload);
    } catch { finish(); }
  };
  socket.onclose = finish;
  socket.onerror = finish;
}
