import { router, useLocalSearchParams, useNavigation, type Href } from 'expo-router';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useEffect, useRef, useState, useSyncExternalStore, type ComponentRef } from 'react';
import { localReply, prompts } from '@/nova/assistant';
import { id, type AssistantAction, type Message } from '@/nova/model';
import { useNova } from '@/nova/store';
import { Chip, ChipButton, IconBox, IconButton, Sheet, typeStyle } from '@/nova/design';
import { VoiceAgentPanel } from './voice-agent-panel';
import { color, Copy, Notice } from '@/nova/ui';
import { canListen, canSpeak, listen, speak, subscribeVoice } from '@/nova/voice';

const actions: Record<AssistantAction, { label: string; href: Href }> = {
  sos: { label: 'Open SOS options', href: '/sos' },
  'journey-status': { label: 'Open journeys', href: { pathname: '/modes', params: { tab: 'journeys' } } },
  journey: { label: 'Start a journey', href: '/journey-edit' },
  places: { label: 'Find nearby places', href: '/places' },
  contacts: { label: 'Open trusted contacts', href: '/contacts' },
  trips: { label: 'Open trip planner', href: '/trips' },
  checklist: { label: 'Open travel checklist', href: '/checklist' },
};

const voiceSnapshot = () => (canListen() ? 1 : 0) | (canSpeak() ? 2 : 0);

export function Assistant({ horizontal, title, error }: { horizontal: number; title: string; error: string }) {
  const { data, update, dataScope } = useNova();
  const navigation = useNavigation<{ setParams(params: { voiceJourney?: string }): void }>();
  const { voiceJourney } = useLocalSearchParams<{ voiceJourney?: string }>();
  const [agent, setAgent] = useState(false);
  const voiceContext = data.journeys.find(item => item.id === voiceJourney);
  const agentOpen = agent || !!voiceContext;
  function closeAgent() {
    setAgent(false);
    if (voiceJourney) navigation.setParams({ voiceJourney: undefined });
  }
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [message, setMessage] = useState('');
  const [voiceInfo, setVoiceInfo] = useState(false);
  const [language, setLanguage] = useState('en-IN');
  const activeJourney = [...data.journeys].reverse().find(item => item.status === 'active');
  const voiceCapabilities = useSyncExternalStore(subscribeVoice, voiceSnapshot, () => 0);
  const voice = { input: !!(voiceCapabilities & 1), output: !!(voiceCapabilities & 2) };
  const conversation = useRef<ComponentRef<typeof ScrollView>>(null);
  const followLatest = useRef(true);
  const stopListening = useRef<() => void>(() => {});
  useEffect(() => () => stopListening.current(), []);

  async function send(question: string) {
    const text = question.trim();
    if (!text || busy) return;
    setBusy(true); setMessage(''); followLatest.current = true;
    const reply = localReply(text, activeJourney);
    const messages: Message[] = [{ id: id(), role: 'you', text }, { id: id(), role: 'nova', ...reply }];
    if (await update(current => ({ ...current, messages: [...current.messages, ...messages].slice(-100) }))) setInput('');
    else setMessage('The conversation could not be saved. Try again.');
    setBusy(false);
  }

  function toggleVoice() {
    if (!voice.input) { setVoiceInfo(true); return; }
    if (listening) { stopListening.current(); setListening(false); return; }
    setMessage('');
    setListening(true);
    stopListening.current = listen(text => { setInput(text.slice(0, 500)); setListening(false); },
      error => { setMessage(error); setListening(false); }, language);
  }

  return <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <View style={[styles.header, { paddingHorizontal: horizontal }]}>
      <View style={{ flex: 1, gap: 4 }}>
        <Text accessibilityRole="header" style={typeStyle.title}>{title}</Text>
        <Text style={typeStyle.small}>A little guidance for your everyday journeys.</Text>
      </View>
      <IconButton name="help" label="Voice options" onPress={() => setVoiceInfo(true)} />
    </View>
    <ScrollView ref={conversation} style={{ flex: 1 }} keyboardShouldPersistTaps="handled"
      onContentSizeChange={() => {
        if (followLatest.current && data.messages.length) {
          conversation.current?.scrollToEnd({ animated: false });
          followLatest.current = false;
        }
      }}
      contentContainerStyle={[styles.thread, { paddingHorizontal: horizontal }]}>
      <View style={styles.intro}><IconBox name="spark" size={28} />
        <Text style={[typeStyle.label, { flex: 1 }]}>Plan ahead, one question at a time.</Text>
      </View>
      {!!error && <Notice>{error}</Notice>}
      {!!message && <Notice>{message}</Notice>}
      {!data.messages.length && <View style={styles.empty}>
        <IconBox name="spark" size={52} />
        <Text style={typeStyle.section}>How can I help?</Text>
        <Text style={[typeStyle.small, { textAlign: 'center' }]}>Ask about a trip, a check-in or getting help. NOVA uses offline rules and saved journey details.</Text>
      </View>}
      {data.messages.map(item => {
        const own = item.role === 'you';
        const action = item.action ? actions[item.action] : undefined;
        return <View key={item.id} style={[styles.messageRow, own && styles.ownRow]}>
          {!own && <IconBox name="spark" size={28} />}
          <View style={[styles.bubble, own && styles.ownBubble]}>
            <Text style={[typeStyle.small, own && styles.ownLabel]}>{own ? 'You' : 'NOVA'}</Text>
            <Text style={[typeStyle.body, own && styles.ownText]}>{item.text}</Text>
            {action && <ChipButton name="arrow" label={action.label} onPress={() => router.push(item.action === 'journey-status' && activeJourney ? { pathname: '/journey', params: { id: activeJourney.id } } : action.href)} />}
            {!own && voice.output && <IconButton name="sound" label="Read response aloud" onPress={async () => {
              try { await speak(item.text); } catch { setMessage('This response could not be read aloud.'); }
            }} />}
          </View>
        </View>;
      })}
    </ScrollView>
    <View style={[styles.composer, { paddingHorizontal: horizontal }]}>
      <Text style={typeStyle.small}>NOVA offers guidance, not emergency response.</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.prompts}>
        <ChipButton name="sos" label="Emergency options" onPress={() => router.push('/sos')} />
        <ChipButton name="mic" label="Voice assistant" onPress={() => {
          stopListening.current(); setListening(false); setAgent(true);
        }} />
        {prompts.map(prompt => <ChipButton key={prompt} label={prompt} disabled={busy} onPress={() => send(prompt)} />)}
      </ScrollView>
      {(listening || busy) && <Chip paint={listening ? 'coral' : 'lavender'} label={listening ? 'Listening…' : 'Saving reply…'} />}
      <View style={styles.inputRow}>
        <IconButton name={listening ? 'stop' : 'mic'} danger={listening}
          label={listening ? 'Stop listening' : voice.input ? 'Use microphone' : 'Voice input availability'}
          onPress={voice.input && !listening ? () => setVoiceInfo(true) : toggleVoice} />
        <TextInput accessibilityLabel="Ask about travel safety" value={input} onChangeText={setInput}
          placeholder="Ask NOVA…" placeholderTextColor={color.muted} multiline maxLength={500} style={styles.field} />
        <IconButton name="send" label="Send question" disabled={busy || !input.trim()} onPress={() => send(input)} />
      </View>
    </View>
    {agentOpen && <Sheet visible title="NOVA voice agent" close={closeAgent}>
      <VoiceAgentPanel key={dataScope + ':' + voiceContext?.id} close={closeAgent} journey={voiceContext} />
    </Sheet>}
    {voiceInfo && <Sheet visible title="Voice options" close={() => setVoiceInfo(false)}>
      <Copy>{voice.input ? 'Voice input runs on this device where supported. Review the transcript before sending.' :
        'On-device voice input is unavailable here. Type a question or use a shortcut.'}</Copy>
      {voice.input && <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        <ChipButton label="English" selected={language === 'en-IN'} disabled={listening} onPress={() => setLanguage('en-IN')} />
        <ChipButton label="हिन्दी" selected={language === 'hi-IN'} disabled={listening} onPress={() => setLanguage('hi-IN')} />
      </View>}
      {voice.input && <ChipButton name="mic" label={listening ? 'Stop listening' : 'Start listening'} onPress={() => {
        setVoiceInfo(false); toggleVoice();
      }} />}
    </Sheet>}
  </KeyboardAvoidingView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, width: '100%', maxWidth: 660, alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: 4, paddingBottom: 7 },
  thread: { flexGrow: 1, paddingVertical: 8, gap: 12 },
  intro: { flexDirection: 'row', alignItems: 'center', gap: 7, padding: 8, borderRadius: 14, backgroundColor: color.lavender },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 12, minHeight: 130 },
  messageRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
  ownRow: { justifyContent: 'flex-end' },
  bubble: { maxWidth: '85%', padding: 11, gap: 5, alignItems: 'flex-start', borderRadius: 17,
    borderBottomLeftRadius: 5, backgroundColor: color.surface, borderWidth: 1, borderColor: color.border },
  ownBubble: { backgroundColor: color.violet, borderColor: color.violet, borderBottomLeftRadius: 17, borderBottomRightRadius: 5 },
  ownLabel: { color: '#E9D9F0' },
  ownText: { color: '#FFF' },
  composer: { gap: 6, paddingVertical: 7, borderTopWidth: 1, borderColor: color.border, backgroundColor: color.background },
  prompts: { gap: 6, paddingBottom: 2 },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
  field: { flex: 1, minWidth: 0, minHeight: 44, maxHeight: 110, borderRadius: 14, paddingHorizontal: 11,
    paddingVertical: 10, backgroundColor: color.surface, borderColor: color.border, borderWidth: 1, color: color.plum, fontSize: 16 },
});
