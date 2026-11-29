import { router } from 'expo-router';
import { useState } from 'react';
import { Chip } from '@/nova/design';
import { useNova } from '@/nova/store';
import { Button, Card, Copy, Field, Heading, Notice, Row } from '@/nova/ui';

export function CloudAccount() {
  const { cloud } = useNova();
  const [deleting, setDeleting] = useState(false);
  const [deletionText, setDeletionText] = useState('');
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
        {cloud.configured && <Button label="Sign in or create account" onPress={() => router.push('/email-sign-in')} />}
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
        <Button label={deleting ? 'Cancel account deletion' : 'Delete cloud account'} tone="danger" disabled={busy} onPress={() => {
          setDeleting(!deleting); setDeletionText('');
        }} />
        {deleting && <>
          <Copy>This permanently deletes your Supabase account, cloud records and shared Circle content. Device data can be cleared separately in Privacy.</Copy>
          <Field label="Type DELETE to confirm" value={deletionText} onChangeText={setDeletionText} autoCapitalize="characters" />
          <Button label="Permanently delete cloud account" tone="danger" disabled={busy || deletionText !== 'DELETE'}
            onPress={() => run(async () => {
              const result = await cloud.service<{ deleted: boolean }>('delete-account', { confirm: deletionText });
              if (result.deleted !== true) throw new Error('Account deletion could not be confirmed.');
              setDeleting(false); setDeletionText('');
              await cloud.signOut();
              setMessage('Cloud account deleted. Device data is still available.');
            })} />
        </>}
        <Button label="Sign out" tone="quiet" disabled={busy} onPress={() => run(cloud.signOut)} />
      </>}
    <Button label="Emergency push and contact consent" tone="quiet" onPress={() => router.push('/emergency-alerts')} />
    {!!(message || cloud.message) && <Notice>{message || cloud.message}</Notice>}
  </Card>;
}
