import { useRouter, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Linking, Modal, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { composeGroupSms, composeSms, currentLocation } from '@/nova/device';
import { arrivalDeadline, emergencyDirectory, emergencyMessage, journeyStatus, latestJourneyPoint, missedArrivalMessage, phoneNumber, pointLabel, type Point } from '@/nova/model';
import { lastBackgroundPoint } from '@/nova/background-location';
import { callUri } from '@/nova/phone-handoff';
import { useNova } from '@/nova/store';
import { ListAction, typeStyle } from '@/nova/design';
import { Button, Card, color, Copy, Heading, Notice, Row, Screen } from '@/nova/ui';

type Confirmation = { kind: 'call'; name: string; phone: string } |
  { kind: 'sms'; name: string; phone: string; message: string } |
  { kind: 'group'; name: string; phones: string[]; message: string };
const handoffPhones = (action: Confirmation) => action.kind === 'group' ? action.phones : [action.phone];
const handoffKeys = (action: Confirmation) => handoffPhones(action).map(phone =>
  (action.kind === 'call' ? 'call:' : 'sms:') + phoneNumber(phone));

export default function SosScreen() {
  const { dataScope } = useNova();
  const params = useLocalSearchParams<{ journey?: string; arrival?: string }>();
  return <EmergencyOptions key={dataScope + ':' + params.journey + ':' + params.arrival} />;
}

export function EmergencyOptions() {
  const router = useRouter();
  const { data, dataScope, update } = useNova();
  const params = useLocalSearchParams<{ journey?: string; arrival?: string }>();
  const [point, setPoint] = useState<Point>();
  const [journeyDetails, setJourneyDetails] = useState(false);
  const [confirm, setConfirm] = useState<Confirmation>();
  const [status, setStatus] = useState('');
  const handingOff = useRef(false);
  const open = useRef(true);
  useEffect(() => { open.current = true; return () => { open.current = false; }; }, []);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState('');
  const [chosen, setChosen] = useState<string[]>();
  const [previousAttempt, setPreviousAttempt] = useState(false);
  const [locating, setLocating] = useState(false);
  const [showLocation, setShowLocation] = useState(false);
  const [showContacts, setShowContacts] = useState(false);
  const missed = params.arrival === 'missed';
  const requested = data.journeys.find(item => item.id === params.journey && item.status === 'active');
  const journey = missed ? requested : requested ?? [...data.journeys].reverse().find(item => item.status === 'active');
  const savedPoint = journey && latestJourneyPoint(journey.location, lastBackgroundPoint(dataScope, journey.id));
  const validMissed = journey && journeyStatus(journey) === 'missed';
  const directory = data.profile ? emergencyDirectory[data.profile.country] : undefined;
  const number = data.preferences.emergencyNumber || directory?.phone;
  const message = missed && journey ? missedArrivalMessage(journey, data.profile?.name,
    savedPoint) :
    emergencyMessage(point, journeyDetails ? journey : undefined);
  const priority = (contact: typeof data.contacts[number]) =>
    Number(contact.primary) + (missed && journey?.contactIds.includes(contact.id) ? 2 : 0);
  const contacts = [...data.contacts].sort((a, b) => priority(b) - priority(a));
  const deadline = journey ? arrivalDeadline(journey) : undefined;
  const previousKeys = journey?.escalationHandoffs?.deadline === deadline ? journey?.escalationHandoffs?.keys : undefined;
  const selection = chosen ?? (journey?.contactIds ?? []);
  const group = contacts.filter(contact => selection.includes(contact.id) && /^\+?\d{7,15}$/.test(phoneNumber(contact.phone)));
  const groupPhones = [...new Set(group.map(contact => phoneNumber(contact.phone)))];

  function review(action: Confirmation) {
    setPreviousAttempt(missed && handoffKeys(action).some(key => previousKeys?.includes(key)));
    setResult('');
    setConfirm(action);
  }

  async function execute() {
    if (!confirm || handingOff.current || (missed && !validMissed)) return;
    handingOff.current = true;
    setBusy(true);
    setStatus('');
    let reserved: string[] = [];
    try {
      if (missed && journey && deadline !== undefined) {
        const keys = handoffKeys(confirm);
        let permitted = false;
        const saved = await update(current => {
          const item = current.journeys.find(candidate => candidate.id === journey.id);
          if (!item || journeyStatus(item) !== 'missed' || arrivalDeadline(item) !== deadline) return current;
          const numbers = new Set(current.contacts.map(contact => phoneNumber(contact.phone)));
          const configuredNumber = current.preferences.emergencyNumber ||
            (current.profile && emergencyDirectory[current.profile.country]?.phone);
          if (confirm.kind === 'call' && configuredNumber) numbers.add(phoneNumber(configuredNumber));
          if (!handoffPhones(confirm).every(phone => numbers.has(phoneNumber(phone)))) return current;
          const existing = item.escalationHandoffs?.deadline === deadline ? item.escalationHandoffs.keys : [];
          if (!previousAttempt && keys.some(key => existing.includes(key))) return current;
          permitted = true;
          reserved = keys.filter(key => !existing.includes(key));
          const handoff = { deadline, keys: [...existing, ...reserved] };
          return { ...current, journeys: current.journeys.map(candidate =>
            candidate.id === item.id ? { ...item, escalationHandoffs: handoff } : candidate) };
        });
        if (!open.current) return;
        if (!saved || !permitted) {
          setResult('This handoff was already requested, changed, or could not be saved. Close this review and check the current emergency options.');
          return;
        }
      }
      if (confirm.kind === 'call') {
        await Linking.openURL(callUri(confirm.phone));
        setResult('Dialler opened. Tap Call yourself. NOVA cannot verify whether the call connects.');
      } else if (confirm.kind === 'group') {
        setResult(await composeGroupSms(confirm.phones, confirm.message));
      } else {
        setResult(await composeSms(confirm.phone, confirm.message));
      }
    } catch {
      if (reserved.length && journey && deadline !== undefined) {
        await update(current => ({
          ...current, journeys: current.journeys.map(item => item.id === journey.id && item.escalationHandoffs?.deadline === deadline
            ? { ...item, escalationHandoffs: { deadline, keys: item.escalationHandoffs.keys.filter(key => !reserved.includes(key)) } } : item),
        }));
      }
      setResult(confirm.kind === 'call' ? 'The dialler could not be opened. Dial the displayed number manually if available.' :
        'The messaging app could not be opened. Copy the draft and send it manually or try one contact at a time.');
    } finally { handingOff.current = false; setBusy(false); }
  }
  if (missed && !validMissed) return <Screen title="Missed-arrival escalation"><Copy>This journey no longer has a missed arrival.</Copy></Screen>;

  return <Screen title={missed ? 'Missed-arrival escalation' : 'Help, your way.'} subtitle="Choose the support you need right now.">
    {!missed && <Card tone="lavender"><Copy>No alert has been sent.</Copy></Card>}
    {missed && journey && <Notice>Arrival is still unconfirmed. NOVA has not sent a message or placed a call.
      Use the options below or return to the journey to resolve the alert.</Notice>}
    {missed && journey && <Button label="Return to journey or cancel escalation" tone="quiet"
      onPress={() => router.replace({ pathname: '/journey', params: { id: journey.id } })} />}
    <Card tone="coral"><Heading>Call emergency services</Heading>
      {number ? <>
        <Copy>{data.preferences.emergencyNumber ? 'Your saved emergency number' : data.profile?.country} · {number}</Copy>
        <Copy>Confirm this number applies where you are now before opening the dialler.</Copy>
        <Button label={'Review emergency number · ' + number} tone="danger"
          onPress={() => review({ kind: 'call', name: 'Emergency services', phone: number })} />
        {directory && !data.preferences.emergencyNumber && <Button label="View official source" tone="quiet"
          onPress={() => Linking.openURL(directory.source).catch(() => setStatus('The official source could not be opened.'))} />}
      </> : <Copy>No emergency number is available for your selected country. Use your local emergency service number.</Copy>}
      <Button label="Emergency preferences" tone="quiet" onPress={() => router.push('/settings')} />
    </Card>
    {!missed && <>
      <View style={styles.option}><ListAction name="people" title="Contact someone you trust"
        detail={contacts.length + (contacts.length === 1 ? ' trusted contact saved' : ' trusted contacts saved')}
        onPress={() => setShowContacts(value => !value)} /></View>
      <View style={styles.option}><ListAction name="pin" title="Share your location"
        detail={point ? 'Location added to the draft' : 'Choose whether to include your location'}
        onPress={() => setShowLocation(value => !value)} /></View>
    </>}
    {(missed || showLocation) && <Card><Heading>Message details</Heading>
      {missed ? <Copy>Review your saved journey details before sharing. Send the draft yourself in the messaging app.</Copy> :
        <Copy>Location and journey details are optional. The message is a draft until you send it yourself.</Copy>}
      {!missed && <Row><Button label={locating ? 'Finding location…' : 'Get my current location'} tone="quiet" disabled={locating}
        onPress={async () => {
          setLocating(true);
          try { setPoint(await currentLocation()); setStatus('Location is ready to review in the draft.'); }
          catch (error) { setStatus((error as Error).message); }
          finally { setLocating(false); }
        }} />
        {point && <Button label={'Remove location · ' + pointLabel(point)} tone="quiet" onPress={() => setPoint(undefined)} />}
        {journey && <Button label={journeyDetails ? 'Remove journey details' : 'Include journey details'} tone="quiet"
          selected={journeyDetails} onPress={() => setJourneyDetails(!journeyDetails)} />}
      </Row>}
      {!missed && savedPoint && !point &&
        <Button label="Include last saved journey location" tone="quiet" onPress={() => {
          setPoint(savedPoint); setStatus('Last saved location added. It may not reflect your current position.');
        }} />}
      <Copy>If GPS is unavailable, share a landmark or your address manually. If Maps cannot load, share the coordinates. If messaging cannot open, copy the draft or dial the saved number yourself.</Copy>
      {!!point && <Copy>Shared location: {point.address ?? pointLabel(point)}{point.recordedAt ? ' · ' + new Date(point.recordedAt).toLocaleString() : ''}</Copy>}
      <Text selectable accessibilityLabel="Emergency message draft" style={{ color: '#382448', minHeight: 65 }}>{message}</Text>
    </Card>}
    {!missed && <View style={styles.sosCard}>
      <Text accessibilityRole="header" style={[typeStyle.section, styles.light]}>Send an SOS to your contacts</Text>
      <Text style={[typeStyle.small, styles.light]}>Review recipients and details before sending.</Text>
      <Button label="Review SOS alert" onPress={() => {
        setShowLocation(true);
        setShowContacts(true);
      }} />
    </View>}
    {(missed || showContacts) && <Card><Heading>Trusted contacts</Heading>
      {!contacts.length && <Copy>Add trusted contacts to prepare an emergency message.</Copy>}
      {missed && Platform.OS !== 'web' && contacts.length > 0 && <>
        <Copy>Journey contacts are preselected. A group draft may reveal recipients’ numbers to each other. Use individual drafts to keep them separate.</Copy>
        <Row>{contacts.map(contact => <Button key={contact.id} label={contact.name} tone="quiet" selected={selection.includes(contact.id)}
          onPress={() => setChosen(selection.includes(contact.id) ? selection.filter(id => id !== contact.id) : [...selection, contact.id])} />)}</Row>
        <Button label="Review SMS to selected contacts" disabled={!groupPhones.length} onPress={() => {
          if (groupPhones.length === 1) review({ kind: 'sms', name: group[0].name, phone: groupPhones[0], message });
          else review({ kind: 'group', name: group.map(contact => contact.name).join(', '), phones: groupPhones, message });
        }} />
      </>}
      {contacts.map(contact => <Card key={contact.id}><Heading>{contact.name}</Heading><Copy>{contact.phone}</Copy>
        <Row><Button label="Review call" tone="quiet" onPress={() => review({ kind: 'call', name: contact.name, phone: contact.phone })} />
          <Button label="Review SMS" onPress={() => review({ kind: 'sms', name: contact.name, phone: contact.phone, message })} /></Row>
      </Card>)}
      <Button label="Manage trusted contacts" tone="quiet" onPress={() => router.push('/contacts')} />
    </Card>}
    {!missed && <Copy>An SOS does not automatically contact emergency services.</Copy>}
    <Modal visible={!!confirm} transparent animationType="fade"
      onRequestClose={() => { if (!busy) setConfirm(undefined); }}>
      <View style={styles.overlay}>
        <ScrollView style={styles.dialog} contentContainerStyle={styles.dialogContent}
          keyboardShouldPersistTaps="handled" accessibilityViewIsModal>
          {confirm && <Card>
            <Heading>{confirm.kind === 'call' ? 'Confirm call' : 'Confirm SMS draft'}</Heading>
            <Text selectable>{confirm.name} · {handoffPhones(confirm).join(', ')}</Text>
            {previousAttempt && <Notice>A handoff was previously requested for this alert. Check your phone app before opening it again.</Notice>}
            {confirm.kind !== 'call' ? <>
              <Text selectable accessibilityLabel="SMS draft">{confirm.message}</Text>
              <Copy>Review the draft and tap Send in your messaging app. If the draft does not appear there, copy it from this screen.</Copy>
            </> : <Copy>After opening the dialler, confirm the number and place the call yourself.</Copy>}
            {!!result && <Notice>{result}</Notice>}
            <Row>
              <Button label={result ? 'Done' : 'Cancel'} tone="quiet" disabled={busy} onPress={() => setConfirm(undefined)} />
              {!result && <Button label={busy ? 'Opening…' : confirm.kind === 'call' ? (previousAttempt ? 'Reopen dialler' : 'Open dialler') :
                previousAttempt ? 'Reopen messaging app' : 'Open messaging app'}
                disabled={busy} onPress={execute} />}
            </Row>
          </Card>}
        </ScrollView>
      </View>
    </Modal>
    {!!status && <Notice>{status}</Notice>}
  </Screen>;
}

const styles = StyleSheet.create({
  option: { borderRadius: 16, backgroundColor: color.surface, padding: 4 },
  sosCard: { borderRadius: 16, backgroundColor: color.plum, padding: 14, gap: 8 },
  light: { color: '#FFF' },
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 18, backgroundColor: '#24183199' },
  dialog: { width: '100%', maxWidth: 480, maxHeight: '80%', flexGrow: 0 },
  dialogContent: { paddingVertical: 4 },
});
