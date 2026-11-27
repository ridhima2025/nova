import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Linking, Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { composeSms, currentLocation } from '@/nova/device';
import { emergencyDirectory, emergencyMessage, pointLabel, type Point } from '@/nova/model';
import { useNova } from '@/nova/store';
import { Button, Card, Copy, Heading, Notice, Row, Screen } from '@/nova/ui';

type Confirmation = { kind: 'call' | 'sms'; name: string; phone: string; message?: string };

export default function SosScreen() {
  const { data } = useNova();
  const params = useLocalSearchParams<{ journey?: string }>();
  const [point, setPoint] = useState<Point>();
  const [journeyDetails, setJourneyDetails] = useState(false);
  const [confirm, setConfirm] = useState<Confirmation>();
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState('');
  const [locating, setLocating] = useState(false);
  const journey = data.journeys.find(item => item.id === params.journey && item.status === 'active')
    ?? [...data.journeys].reverse().find(item => item.status === 'active');
  const directory = data.profile ? emergencyDirectory[data.profile.country] : undefined;
  const number = data.preferences.emergencyNumber || directory?.phone;
  const message = emergencyMessage(point, journeyDetails ? journey : undefined);
  const contacts = [...data.contacts].sort((a, b) => Number(b.primary) - Number(a.primary));
  function review(action: Confirmation) {
    setResult('');
    setConfirm(action);
  }

  async function execute() {
    if (!confirm) return;
    setBusy(true);
    setStatus('');
    try {
      if (confirm.kind === 'call') {
        await Linking.openURL('tel:' + confirm.phone);
        setResult('Dialler handoff requested. Check your phone app to place the call.');
      } else {
        setResult(await composeSms(confirm.phone, confirm.message ?? ''));
      }
    } catch (error) {
      setResult(confirm.kind === 'call' ? 'The dialler could not be opened. Dial the displayed number manually if available.' :
        (error instanceof Error ? error.message : 'The messaging app could not be opened. Copy the draft to send manually.'));
    } finally { setBusy(false); }
  }
  return <Screen title="Emergency SOS" subtitle="Choose whom to contact and review what you share.">
    <Card><Heading>Emergency services</Heading>
      {number ? <>
        <Copy>{data.preferences.emergencyNumber ? 'Your saved emergency number' : data.profile?.country} · {number}</Copy>
        <Copy>Confirm this number applies where you are now before opening the dialler.</Copy>
        <Button label={'Review emergency call · ' + number} tone="danger"
          onPress={() => review({ kind: 'call', name: 'Emergency services', phone: number })} />
        {directory && !data.preferences.emergencyNumber && <Button label="View official source" tone="quiet"
          onPress={() => Linking.openURL(directory.source).catch(() => setStatus('The official source could not be opened.'))} />}
      </> : <Copy>No emergency number is available for your selected country. Use your local emergency service number.</Copy>}
      <Button label="Emergency preferences" tone="quiet" onPress={() => router.push('/settings')} />
    </Card>
    <Card><Heading>Message details</Heading>
      <Copy>Location and journey details are optional. The message is a draft until you send it yourself.</Copy>
      <Row><Button label={locating ? 'Finding location…' : 'Get my current location'} tone="quiet" disabled={locating}
        onPress={async () => {
          setLocating(true);
          try { setPoint(await currentLocation()); setStatus('Location is ready to review in the draft.'); }
          catch (error) { setStatus((error as Error).message); }
          finally { setLocating(false); }
        }} />
        {point && <Button label={'Remove location · ' + pointLabel(point)} tone="quiet" onPress={() => setPoint(undefined)} />}
        {journey && <Button label={journeyDetails ? 'Remove journey details' : 'Include journey details'} tone="quiet"
          selected={journeyDetails} onPress={() => setJourneyDetails(!journeyDetails)} />}
      </Row>
      {journey?.location && data.preferences.locationSharing && !point &&
        <Button label="Include last saved journey location" tone="quiet" onPress={() => {
          setPoint(journey.location); setStatus('Last saved location added. It may not reflect your current position.');
        }} />}
      <Text selectable accessibilityLabel="Emergency message draft" style={{ color: '#382448', minHeight: 65 }}>{message}</Text>
    </Card>
    <Card><Heading>Trusted contacts</Heading>
      {!contacts.length && <Copy>Add trusted contacts to prepare an emergency message.</Copy>}
      {contacts.map(contact => <Card key={contact.id}><Heading>{contact.name}</Heading><Copy>{contact.phone}</Copy>
        <Row><Button label="Review call" tone="quiet" onPress={() => review({ kind: 'call', name: contact.name, phone: contact.phone })} />
          <Button label="Review SMS" onPress={() => review({ kind: 'sms', name: contact.name, phone: contact.phone, message })} /></Row>
      </Card>)}
      <Button label="Manage trusted contacts" tone="quiet" onPress={() => router.push('/contacts')} />
    </Card>
    <Modal visible={!!confirm} transparent animationType="fade"
      onRequestClose={() => { if (!busy) setConfirm(undefined); }}>
      <View style={styles.overlay}>
        <ScrollView style={styles.dialog} contentContainerStyle={styles.dialogContent}
          keyboardShouldPersistTaps="handled" accessibilityViewIsModal>
          {confirm && <Card>
            <Heading>{confirm.kind === 'call' ? 'Confirm call' : 'Confirm messaging handoff'}</Heading>
            <Copy>{confirm.name} · {confirm.phone}</Copy>
            {confirm.message && <Copy>{confirm.message}</Copy>}
            {!!result && <Notice>{result}</Notice>}
            <Row>
              <Button label={result ? 'Done' : 'Cancel'} tone="quiet" disabled={busy} onPress={() => setConfirm(undefined)} />
              {!result && <Button label={busy ? 'Opening…' : confirm.kind === 'call' ? 'Open dialler' : 'Open messaging app'}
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
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 18, backgroundColor: '#24183199' },
  dialog: { width: '100%', maxWidth: 480, maxHeight: '80%', flexGrow: 0 },
  dialogContent: { paddingVertical: 4 },
});
