import { router } from 'expo-router';
import { requestRecordingPermissionsAsync, setAudioModeAsync, useAudioPlayer, useAudioStream } from 'expo-audio';
import { randomUUID } from 'expo-crypto';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { AppState, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { localReply } from '@/nova/assistant';
import { endJourney, journeyStatus, type Journey } from '@/nova/model';
import { useNova } from '@/nova/store';
import { canListen, listen, speak, stopSpeaking } from '@/nova/voice';
import { assessVoiceTurn, pcmWav, voiceBase64, voiceCheckReply, voiceTurnLanguage, type VoiceCheck, type VoiceLanguage } from '@/nova/voice-agent';
import { prepareVoiceAudio } from '@/nova/voice-media';
import { Icon, typeStyle } from '@/nova/design';
import { Button, color, Copy, Notice, Row } from '@/nova/ui';

type Stage = 'idle' | 'permission' | 'listening' | 'processing' | 'speaking';
type Provider = { speech: boolean; recognition: boolean; speechReason?: string; recognitionReason?: string };
const emptyCheck: VoiceCheck = { attempts: 0, awaitingConfirmation: false };

export function VoiceAgentPanel({ close, journey }: { close: () => void; journey?: Journey }) {
  const { cloud, data, dataScope, update } = useNova();
  const [language, setLanguage] = useState<VoiceLanguage>('en');
  const [provider, setProvider] = useState<Provider>();
  const [murfSpeech, setMurfSpeech] = useState(false);
  const [finch, setFinch] = useState(false);
  const [stage, setStage] = useState<Stage>('idle');
  const [notice, setNotice] = useState('');
  const [check, setCheck] = useState<VoiceCheck>(emptyCheck);
  const [turns, setTurns] = useState<{ transcript: string; reply: string }[]>([]);
  const [saving, setSaving] = useState(false);
  const [resolved, setResolved] = useState(false);
  const sequence = useRef(0);
  const session = useRef<AbortController | undefined>(undefined);
  const stopInput = useRef<() => void>(() => {});
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const release = useRef<() => void>(() => {});
  const buffers = useRef<{ chunks: Uint8Array[]; rate: number; bytes: number } | null>(null);
  const currentStage = useRef<Stage>('idle');
  const { stream } = useAudioStream({ sampleRate: 16000, channels: 1, encoding: 'int16', onBuffer(buffer) {
    const pending = buffers.current;
    if (!pending || buffer.channels !== 1 || (pending.rate && pending.rate !== buffer.sampleRate)) return;
    pending.rate = buffer.sampleRate;
    const bytes = new Uint8Array(buffer.data);
    const count = Math.max(0, Math.min(bytes.length, pending.rate * 14 - pending.bytes)) & ~1;
    if (count) { pending.chunks.push(bytes.slice(0, count)); pending.bytes += count; }
  } });
  const player = useAudioPlayer();

  function phase(next: Stage) { currentStage.current = next; setStage(next); }

  function halt() {
    sequence.current++;
    session.current?.abort();
    clearTimeout(timer.current);
    stopInput.current();
    stopInput.current = () => {};
    buffers.current = null;
    player.pause();
    player.replace(null);
    release.current();
    release.current = () => {};
    void stopSpeaking().catch(() => {});
    currentStage.current = 'idle';
  }

  const stopOnExit = useEffectEvent(halt);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'background') { stopOnExit(); setStage('idle'); }
    });
    return () => { subscription.remove(); stopOnExit(); };
  }, []);

  function client() {
    if (!cloud.userId || cloud.userId !== dataScope || !cloud.emailClient) throw new Error('Sign in to use the Murf demo.');
    return cloud.emailClient;
  }

  async function discover() {
    setNotice('');
    try {
      const state = await client().voice<Provider>('status', {});
      setProvider(state);
      if (!state.speech) setNotice(state.speechReason === 'key_missing'
        ? 'The server is missing its Murf API key. Device speech still works.'
        : state.speechReason === 'entitlement_unconfirmed'
          ? 'Murf playback is off until the server administrator confirms account access and cost. Device speech still works.'
          : 'Murf speech is disabled on the server. Device speech still works.');
      else if (state.recognitionReason === 'entitlement_unconfirmed') {
        setNotice('Murf playback is configured. Finch microphone access still needs account and cost confirmation.');
      }
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not check Murf availability.'); }
  }

  function logOutcome(outcome: NonNullable<VoiceCheck['outcome']>) {
    if (journey?.cloudMonitor && cloud.userId === dataScope && cloud.emailClient) {
      void cloud.emailClient.recordVoiceCheck(journey.id, randomUUID(), outcome).catch(() => {});
    }
  }

  async function play(text: string, run: number) {
    if (murfSpeech) {
      try {
        const output = await client().voice<{ audio: string }>('speech',
          { text: text.slice(0, 350), language, consent: true }, session.current?.signal);
        if (sequence.current !== run) return;
        const audio = prepareVoiceAudio(output.audio);
        release.current = audio.release;
        const sub = player.addListener('playbackStatusUpdate', state => {
          if (state.didJustFinish && sequence.current === run) {
            halt(); phase('idle');
          }
        });
        stopInput.current = () => sub.remove();
        player.replace(audio.uri);
        player.play();
        phase('speaking');
        timer.current = setTimeout(() => {
          if (sequence.current === run) { halt(); phase('idle'); }
        }, 35_000);
        return;
      } catch (error) {
        if (sequence.current !== run) return;
        setNotice((error instanceof Error ? error.message : 'Murf audio unavailable.') + ' Trying device playback.');
      }
    }
    phase('speaking');
    try { await speak(text); }
    catch { if (sequence.current === run) setNotice('Audio playback was unavailable. Read NOVA’s reply below.'); }
    if (sequence.current === run) phase('idle');
  }

  async function answer(transcript: string, run: number) {
    if (sequence.current !== run) return;
    const text = transcript.trim().slice(0, 500);
    clearTimeout(timer.current);
    if (!text && !journey) { phase('idle'); setNotice('No speech detected. Try a short sentence.'); return; }
    phase('processing');
    const next = assessVoiceTurn(text, check);
    if (journey) {
      setCheck(next);
      if (next.outcome) logOutcome(next.outcome);
    }
    const active = journey ?? data.journeys.findLast(item => item.status === 'active');
    const hindi = (language === 'mixed' ? voiceTurnLanguage(text) ?? language : language) !== 'en';
    const contactCount = active && data.contacts.filter(contact => active.contactIds.includes(contact.id)).length;
    const location = active?.cloudMonitor?.point ?? active?.location;
    let privateReply: string | undefined;
    if (!journey && active && /destination|where am i going|गंतव्य|कहाँ जा|kahan ja/i.test(text)) {
      privateReply = hindi ? `आपकी यात्रा का गंतव्य ${active.destination} है।` : `Your journey destination is ${active.destination}.`;
    } else if (!journey && active && /last.?known location|last location|saved location|आखिरी लोकेशन|पिछली लोकेशन/i.test(text)) {
      privateReply = location
        ? (hindi ? 'आपकी पिछली दर्ज लोकेशन' : 'Your last saved location') + ' — ' +
          (location.address || `${location.latitude.toFixed(4)}, ${location.longitude.toFixed(4)}`) +
          (location.recordedAt ? ` · ${new Date(location.recordedAt).toLocaleString()}` : '')
        : hindi ? 'इस यात्रा की कोई लोकेशन दर्ज नहीं है।' : 'This journey has no saved location.';
    } else if (!journey && active && /who.*contact|trusted contacts?|भरोसेमंद संपर्क|trusted circle/i.test(text)) {
      privateReply = hindi ? `इस यात्रा के लिए चुने गए भरोसेमंद संपर्क: ${contactCount}।` :
        `Trusted contacts selected for this journey: ${contactCount}.`;
    }
    const reply = privateReply ?? (journey ? voiceCheckReply(language, next) :
      localReply(text, active ? { ...active, destination: hindi ? 'आपकी यात्रा' : 'Your journey' } : undefined).text);
    setTurns(previous => [...previous.slice(-7), { transcript: text || 'No speech detected', reply }]);
    if (privateReply) {
      phase('speaking');
      try { await speak(reply); }
      catch { if (sequence.current === run) setNotice('Audio playback was unavailable. Read NOVA’s reply below.'); }
      if (sequence.current === run) phase('idle');
    } else await play(reply, run);
  }

  async function finishFinch(run: number) {
    if (sequence.current !== run || currentStage.current !== 'listening') return;
    clearTimeout(timer.current);
    const pending = buffers.current;
    buffers.current = null;
    phase('processing');
    stopInput.current();
    stopInput.current = () => {};
    if (!pending?.bytes) { await answer('', run); return; }
    try {
      const audio = voiceBase64(pcmWav(pending.chunks, pending.rate));
      const result = await client().voice<{ transcript: string }>('recognition',
        { audio, consent: true, language }, session.current?.signal);
      await answer(result.transcript, run);
    } catch (error) {
      if (sequence.current !== run) return;
      phase('idle');
      setNotice(error instanceof Error ? error.message : 'Finch could not transcribe this turn.');
    }
  }

  async function start() {
    if (currentStage.current !== 'idle' || done) return;
    halt();
    const run = sequence.current;
    session.current = new AbortController();
    setNotice('');
    phase('permission');
    if (finch && stream) {
      try {
        const permission = await requestRecordingPermissionsAsync();
        if (sequence.current !== run) return;
        if (!permission.granted) throw new Error('Allow microphone access in device settings.');
        await setAudioModeAsync({ allowsRecording: true, allowsBackgroundRecording: false, playsInSilentMode: true });
        if (sequence.current !== run) { await setAudioModeAsync({ allowsRecording: false }); return; }
        stopInput.current = () => {
          try { stream.stop(); } catch { /* Already released. */ }
          void setAudioModeAsync({ allowsRecording: false }).catch(() => {});
        };
        buffers.current = { chunks: [], rate: 0, bytes: 0 };
        await stream.start();
        if (sequence.current !== run) { stream.stop(); return; }
        phase('listening');
        timer.current = setTimeout(() => { void finishFinch(run); }, 7000);
      } catch (error) {
        if (sequence.current !== run) return;
        halt(); phase('idle');
        setNotice(error instanceof Error ? error.message : 'Microphone could not start.');
      }
    } else {
      phase('listening');
      timer.current = setTimeout(() => {
        if (sequence.current !== run) return;
        stopInput.current();
        void answer('', run);
      }, 12000);
      stopInput.current = listen(text => { void answer(text, run); }, error => {
        if (sequence.current !== run) return;
        clearTimeout(timer.current);
        if (/no speech/i.test(error)) { void answer('', run); return; }
        phase('idle'); setNotice(error);
      }, language === 'en' ? 'en-IN' : 'hi-IN');
    }
  }

  async function confirmArrival() {
    if (saving || !journey || check.outcome !== 'safe_confirmed') return;
    setSaving(true);
    try {
      const saved = await update(current => {
        const item = current.journeys.find(candidate => candidate.id === journey.id);
        if (!item || journeyStatus(item) !== 'missed') throw new Error('This journey is no longer awaiting arrival.');
        return { ...current, journeys: current.journeys.map(candidate =>
          candidate.id === item.id ? endJourney(item, 'completed', Date.now()) : candidate) };
      });
      if (saved) {
        setResolved(true);
        setNotice('Arrival saved on this phone. Cloud resolution still needs server acknowledgement if monitoring is enabled.');
      } else setNotice('Could not save arrival. Use the journey’s confirmation control.');
    } finally { setSaving(false); }
  }

  const done = !!journey && (journey.status !== 'active' || check.outcome === 'needs_help' || check.outcome === 'safe_confirmed' || check.attempts >= 3);
  return <>
    <Copy>{journey ? 'NOVA arrival check. Say whether you arrived safely or need help.' :
      'Speak a short turn. NOVA uses safety rules to answer and can read replies aloud.'}</Copy>
    <Copy>Device speech stays local. Enabling Finch sends the short recording to Murf. Enabling Murf playback sends the reply text. Recording is turn-based and stops when NOVA goes into the background.</Copy>
    <Row>{([['en', 'English'], ['hi', 'हिन्दी'], ['mixed', 'Hinglish']] as const).map(([value, label]) =>
      <Button key={value} label={label} selected={language === value} tone="quiet" disabled={stage !== 'idle'} onPress={() => setLanguage(value)} />)}</Row>
    {cloud.userId && <Button label="Check Murf demo access" tone="quiet" disabled={stage !== 'idle'} onPress={discover} />}
    <Row>
      {provider?.speech && <Button label={murfSpeech ? 'Murf playback on' : 'Use Murf playback'} selected={murfSpeech}
        tone="quiet" disabled={stage !== 'idle'} onPress={() => setMurfSpeech(!murfSpeech)} />}
      {provider?.recognition && Platform.OS !== 'web' && !!stream && <Button label={finch ? 'Finch microphone on' : 'Use Finch microphone'}
        selected={finch} tone="quiet" disabled={stage !== 'idle'} onPress={() => setFinch(!finch)} />}
    </Row>
    {!!notice && <Notice>{notice}</Notice>}
    {!done && <View style={voiceStyles.console}>
      <View style={[voiceStyles.outerRing, stage === 'listening' && voiceStyles.ringActive]}>
        <View style={voiceStyles.innerRing}>
          <Pressable accessibilityRole="button" accessibilityLabel={finch && stage === 'listening' ? 'Finish turn' : 'Speak to NOVA'}
            accessibilityState={{ disabled: (stage !== 'idle' && !(finch && stage === 'listening')) || (!finch && !canListen()) }}
            disabled={(stage !== 'idle' && !(finch && stage === 'listening')) || (!finch && !canListen())}
            onPress={() => finch && stage === 'listening' ? finishFinch(sequence.current) : start()}
            style={({ pressed }) => [voiceStyles.microphone, pressed && { opacity: 0.75 }]}>
            <Icon name={finch && stage === 'listening' ? 'stop' : 'mic'} tint="#FFF" size={34} />
          </Pressable>
        </View>
      </View>
      <Text accessibilityLiveRegion="polite" style={typeStyle.section}>
        {{ idle: 'Speak to NOVA', permission: 'Checking microphone…', listening: 'Listening…',
          processing: 'Processing speech…', speaking: 'Speaking…' }[stage]}
      </Text>
    </View>}
    {turns.map((turn, index) => <View key={index} style={voiceStyles.turn}>
      <View style={voiceStyles.userBubble}><Text style={typeStyle.label}>You</Text><Copy>{turn.transcript}</Copy></View>
      <View style={voiceStyles.novaBubble}><Text style={typeStyle.label}>NOVA</Text><Copy>{turn.reply}</Copy></View>
    </View>)}
    {!finch && !canListen() && <Copy>Install a supported offline language pack or use the Assistant’s typed input.</Copy>}
    {stage !== 'idle' && <Button label="Stop current turn" tone="quiet" onPress={() => { halt(); phase('idle'); }} />}
    {journey && check.outcome === 'safe_confirmed' && !resolved && <Button label="Confirm arrival" disabled={saving} onPress={confirmArrival} />}
    {journey?.status === 'active' && (check.outcome === 'needs_help' || (done && check.outcome !== 'safe_confirmed')) &&
      <Button label="Review emergency options" tone="danger" onPress={() => {
        halt(); close(); router.push({ pathname: '/sos', params: { journey: journey.id, arrival: 'missed' } });
      }} />}
    <Button label="End voice session" tone="quiet" onPress={() => { halt(); close(); }} />
  </>;
}

const voiceStyles = StyleSheet.create({
  console: { alignItems: 'center', gap: 9, paddingVertical: 10 },
  outerRing: { width: 136, height: 136, borderRadius: 68, backgroundColor: color.background, alignItems: 'center', justifyContent: 'center' },
  ringActive: { backgroundColor: '#DFCEE9' },
  innerRing: { width: 109, height: 109, borderRadius: 55, backgroundColor: color.lavender, alignItems: 'center', justifyContent: 'center' },
  microphone: { width: 82, height: 82, borderRadius: 41, backgroundColor: color.plum, alignItems: 'center', justifyContent: 'center' },
  turn: { gap: 5 },
  userBubble: { gap: 3, borderRadius: 14, backgroundColor: color.background, padding: 9 },
  novaBubble: { gap: 3, borderRadius: 14, backgroundColor: color.lavender, padding: 9 },
});
