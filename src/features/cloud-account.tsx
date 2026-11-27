import { router } from 'expo-router';
import { useState } from 'react';
import { Chip } from '@/nova/design';
import { useNova } from '@/nova/store';
import { Button, Card, Copy, Heading, Notice, Row } from '@/nova/ui';

export function CloudAccount() {
  const { cloud } = useNova();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const status = cloud.status === 'synced' ? 'Synced' :
    cloud.status === 'offline' ? 'Offline' :
    cloud.status === 'error' || cloud.status === 'conflict' ? 'Failed' : 'Pending';

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try { await action(); setConfirm(false); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'The account action could not be completed.'); }
    finally { setBusy(false); }
  }

  return <Card>
    <Heading>Account and cloud sync</Heading>
    <Chip label={cloud.status === 'restoring' ? 'Checking sign-in…' : cloud.userId ? 'Signed in' : 'Guest mode'} />
    {cloud.status === 'restoring' ? <Copy>Opening your saved session. Device data is still available.</Copy> :
      !cloud.userId ? <>
        <Copy>{cloud.configured ? 'Guest data stays on this device.' : 'Cloud sign-in is unavailable. Guest data stays on this device.'}</Copy>
        {cloud.configured && <Button label="Sign in or create account" onPress={() => router.push('/phone-sign-in')} />}
      </> : <>
        {cloud.syncEnabled ? <>
          <Chip label={status} paint={status === 'Synced' ? 'mint' : status === 'Failed' || status === 'Offline' ? 'coral' : 'sand'} />
          {cloud.status === 'syncing' && <Copy>Checking for changes…</Copy>}
          <Row>
            <Button label="Sync now" tone="quiet" disabled={busy || cloud.status === 'syncing'} onPress={() => run(cloud.syncNow)} />
            <Button label="Pause sync" tone="quiet" disabled={busy || cloud.status === 'syncing'} onPress={() => run(cloud.disableSync)} />
          </Row>
        </> : <>
          <Copy>{cloud.status === 'offline' ? 'Offline. Cloud sync is off.' : 'Cloud sync is off.'}</Copy>
          {confirm ? <>
            <Copy>Sync backs up profile and preferences, trusted contacts, journeys, trips, checklist and travel notes, and private Circle records. Media and attachments stay on this device.</Copy>
            <Button label="Enable sync" disabled={busy} onPress={() => run(() => cloud.enableSync({ consent: true }))} />
            {!cloud.guestImported && <Button label="Enable sync and copy guest records" tone="quiet" disabled={busy} onPress={() =>
              run(() => cloud.enableSync({ consent: true, importGuest: true }))} />}
            <Button label="Cancel" tone="quiet" disabled={busy} onPress={() => setConfirm(false)} />
          </> : <Button label="Set up cloud sync" disabled={busy} onPress={() => setConfirm(true)} />}
        </>}
        {!!cloud.persistenceWarning && <Copy>{cloud.persistenceWarning}</Copy>}
        <Button label="Sign out" tone="quiet" disabled={busy} onPress={() => run(cloud.signOut)} />
      </>}
    {!!(message || cloud.message) && <Notice>{message || cloud.message}</Notice>}
  </Card>;
}
