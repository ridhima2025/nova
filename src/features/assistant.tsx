import { router, type Href } from 'expo-router';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { localReply, prompts } from '@/nova/assistant';
import { id, type AssistantAction, type Message } from '@/nova/model';
import { useNova } from '@/nova/store';
import { Chip, ChipButton, IconBox, IconButton, Sheet, typeStyle } from '@/nova/design';
import { color, Copy, Notice } from '@/nova/ui';
import { canListen, canSpeak, listen, speak } from '@/nova/voice';

const actions: Record<AssistantAction, { label: string; href: Href }> = {
  sos: { label: 'Open SOS options', href: '/sos' },
  journey: { label: 'Start a journey', href: '/journey-edit' },
  places: { label: 'Find nearby places', href: '/places' },
  contacts: { label: 'Open trusted contacts', href: '/contacts' },
  trips: { label: 'Open trip planner', href: '/trips' },
  checklist: { label: 'Open travel checklist', href: '/checklist' },
};

export function Assistant({ horizontal, title, error }: { horizontal: number; title: string; error: string }) {
  const { data, update } = useNova();
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [message, setMessage] = useState('');
  const [voiceInfo, setVoiceInfo] = useState(false);
  const [voice, setVoice] = useState({ input: false, output: false });
  const conversation = useRef<ComponentRef<typeof ScrollView>>(null);
  const followLatest = useRef(true);
  const stopListening = useRef<() => void>(() => {});
  useEffect(() => {
    setVoice({ input: canListen(), output: canSpeak() });
    return () => stopListening.current();
  }, []);

  async function send(question: string) {
    const text = question.trim();
    if (!text || busy) return;
    setBusy(true); setMessage(''); followLatest.current = true;
    const reply = localReply(text);
    const messages: Message[] = [{ id: id(), role: 'you', text }, { id: id(), role: 'nova', ...reply }];
    if (await update(current => ({ ...current, messages: [...current.messages, ...messages].slice(-100) }))) setInput('');
    else setMessage('The conversation could not be saved. Try again.');
    setBusy(false);
  }

  function toggleVoice() {
    if (!voice.input) { setVoiceInfo(true); return; }
    if (listening) { stopListening.current(); setListening(false); return; }
    setListening(true);
    stopListening.current = listen(text => { setInput(text.slice(0, 500)); setListening(false); },
      error => { setMessage(error); setListening(false); });
  }

  return <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <View style={[styles.header, { paddingHorizontal: horizontal }]}>
      <Text accessibilityRole="header" style={[typeStyle.title, { flex: 1 }]}>{title}</Text>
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
      {!!error && <Notice>{error}</Notice>}
      {!!message && <Notice>{message}</Notice>}
      {!data.messages.length && <View style={styles.empty}>
        <IconBox name="spark" size={52} />
        <Text style={typeStyle.section}>How can I help?</Text>
        <Text style={[typeStyle.small, { textAlign: 'center' }]}>Ask about a trip, a check-in or getting help. Replies work offline.</Text>
      </View>}
      {data.messages.map(item => {
        const own = item.role === 'you';
        const action = item.action ? actions[item.action] : undefined;
        return <View key={item.id} style={[styles.messageRow, own && styles.ownRow]}>
          {!own && <IconBox name="spark" size={28} />}
          <View style={[styles.bubble, own && styles.ownBubble]}>
            <Text style={[typeStyle.small, own && styles.ownLabel]}>{own ? 'You' : 'NOVA'}</Text>
            <Text style={[typeStyle.body, own && styles.ownText]}>{item.text}</Text>
            {action && <ChipButton name="arrow" label={action.label} onPress={() => router.push(action.href)} />}
            {!own && voice.output && <IconButton name="sound" label="Read response aloud" onPress={() => {
              try { speak(item.text); } catch { setMessage('This response could not be read aloud.'); }
            }} />}
          </View>
        </View>;
      })}
    </ScrollView>
    <View style={[styles.composer, { paddingHorizontal: horizontal }]}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.prompts}>
        <ChipButton name="sos" label="Emergency options" onPress={() => router.push('/sos')} />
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
    {voiceInfo && <Sheet visible title="Voice options" close={() => setVoiceInfo(false)}>
      <Copy>{voice.input ? 'Voice recognition may use your browser’s speech service. Review the transcript before sending.' :
        'Voice input is unavailable on this device or browser. You can type a question or use a shortcut.'}</Copy>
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
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 12, minHeight: 130 },
  messageRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
  ownRow: { justifyContent: 'flex-end' },
  bubble: { maxWidth: '85%', padding: 11, gap: 5, alignItems: 'flex-start', borderRadius: 17,
    borderBottomLeftRadius: 5, backgroundColor: color.surface, borderWidth: 1, borderColor: color.border },
  ownBubble: { backgroundColor: color.plum, borderColor: color.plum, borderBottomLeftRadius: 17, borderBottomRightRadius: 5 },
  ownLabel: { color: '#E9D9F0' },
  ownText: { color: '#FFF' },
  composer: { gap: 6, paddingVertical: 7, borderTopWidth: 1, borderColor: color.border, backgroundColor: color.background },
  prompts: { gap: 6, paddingBottom: 2 },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
  field: { flex: 1, minWidth: 0, minHeight: 44, maxHeight: 110, borderRadius: 14, paddingHorizontal: 11,
    paddingVertical: 10, backgroundColor: color.surface, borderColor: color.border, borderWidth: 1, color: color.plum, fontSize: 16 },
});
