export type VoiceLanguage = 'en' | 'hi' | 'mixed';
export type VoiceOutcome = 'needs_help' | 'safe_candidate' | 'safe_confirmed' | 'unverified';
export type VoiceCheck = { awaitingConfirmation: boolean; attempts: number; outcome?: VoiceOutcome };

export function voiceTurnLanguage(text: string): VoiceLanguage | undefined {
  if (/\p{Script=Devanagari}/u.test(text)) return 'hi';
  if (/\b(main|mujhe|pahunch|pahunchi|gayi|gaya|madad|khatra|nahi|nahin|chahiye|surakshit)\b/i.test(text)) return 'mixed';
  return /[a-z]/i.test(text) ? 'en' : undefined;
}

export function assessVoiceTurn(text: string, check: VoiceCheck): VoiceCheck {
  if (check.outcome === 'safe_confirmed' || check.outcome === 'needs_help' || check.attempts >= 3) return check;
  const value = text.normalize('NFKC').toLowerCase().replace(/[’']/g, '').replace(/[^\p{L}\p{M}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  const attempts = check.attempts + 1;
  // Recognition is advisory. Contradictions and conditional or quoted statements never resolve an alert.
  if (/\b(unsafe|danger|save me|need help|not safe|help me|madad chahiye|khatra|surakshit nahi[n]?|safe nahi[n]?)\b|असुरक्षित|खतरा|मदद चाहिए|सुरक्षित नहीं|safe नहीं/u.test(value)) {
    return { attempts, awaitingConfirmation: false, outcome: 'needs_help' };
  }
  const arrival = /^(i (have )?(arrived|reached) safely|i am safe and have arrived|(?:main )?(surakshit|safe) (pahunch|pahuch) (gayi|gai|gaya) (hoon|hun|hu)|मैं (safe|सेफ|सुरक्षित) (पहुँच|पहुंच) (गई|गया) (हूँ|हूं))$/u;
  if (arrival.test(value)) return { attempts, awaitingConfirmation: true,
    outcome: check.awaitingConfirmation ? 'safe_confirmed' : 'safe_candidate' };
  return { attempts, awaitingConfirmation: false, outcome: 'unverified' };
}

export function voiceCheckReply(language: VoiceLanguage, turn: VoiceCheck) {
  const hi = language !== 'en';
  switch (turn.outcome) {
    case 'needs_help': return hi ? 'मैं नोवा हूँ। आपका अलर्ट खुला है। सहायता के विकल्प देखने के लिए एस ओ एस खोलें।' :
      'This is NOVA. Your alert stays open. Open SOS to review how to contact someone.';
    case 'safe_confirmed': return hi ? 'सुरक्षित पहुँचने की बात सुनी। यात्रा में आगमन की पुष्टि करें।' :
      'I heard that you arrived safely. Confirm arrival in your journey to close the alert.';
    case 'safe_candidate': return hi ? 'पुष्टि के लिए दोबारा कहें: मैं सुरक्षित पहुँच गई हूँ।' :
      'To verify what I heard, please repeat: I arrived safely.';
    default: return turn.attempts >= 3 ? (hi ? 'सुरक्षा की पुष्टि नहीं हुई। आपका अलर्ट खुला है।' :
      'I could not verify your arrival. Your alert stays open.') :
      hi ? 'मैं नोवा हूँ। क्या आप सुरक्षित पहुँची हैं, या आपको मदद चाहिए?' :
      'This is NOVA. Have you arrived safely, or do you need help?';
  }
}

export function pcmWav(chunks: Uint8Array[], rate: number): Uint8Array {
  const size = chunks.reduce((total, item) => total + item.byteLength, 0);
  const wav = new Uint8Array(size + 44);
  const view = new DataView(wav.buffer);
  for (const [at, text] of [[0,'RIFF'], [8,'WAVE'], [12,'fmt '], [36,'data']] as const) {
    for (let i = 0; i < text.length; i++) wav[at + i] = text.charCodeAt(i);
  }
  for (const [at, value] of [[4,size+36],[16,16],[24,rate],[28,rate*2],[40,size]]) view.setUint32(at, value, true);
  for (const [at, value] of [[20,1],[22,1],[32,2],[34,16]]) view.setUint16(at, value, true);
  let offset = 44;
  for (const chunk of chunks) { wav.set(chunk, offset); offset += chunk.length; }
  return wav;
}

export function voiceBase64(bytes: Uint8Array): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let result = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const x = bytes[i], y = bytes[i + 1] ?? 0, z = bytes[i + 2] ?? 0;
    result += alphabet[x >> 2] + alphabet[((x & 3) << 4) | (y >> 4)] +
      (i + 1 < bytes.length ? alphabet[((y & 15) << 2) | (z >> 6)] : '=') +
      (i + 2 < bytes.length ? alphabet[z & 63] : '=');
  }
  return result;
}
