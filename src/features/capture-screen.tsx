import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { exportEvidence } from '@/nova/evidence';
import { MediaPreview } from '@/nova/media';
import { id, type Media } from '@/nova/model';
import { discardCapture, removeMedia, saveMedia } from '@/nova/storage';
import { useNova } from '@/nova/store';
import { Button, Card, Copy, Heading, Notice, Row, Screen } from '@/nova/ui';
import { Recorder } from './recorder';

export type CaptureDraft = { uri: string; kind: Media['kind']; extension: string };

export function CaptureScreen() {
  const { library } = useLocalSearchParams<{ library?: string }>();
  const { data, update } = useNova();
  const [showLibrary, setLibrary] = useState(library === '1');
  const [draft, setDraft] = useState<CaptureDraft>();
  useEffect(() => () => {
    if (!draft) return;
    try { discardCapture(draft.uri); } catch { /* The OS can reclaim temporary capture files. */ }
  }, [draft]);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [confirm, setConfirm] = useState<string>();
  const [selected, setSelected] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');

  function discard() {
    setDraft(undefined);
    setConfirmDiscard(false);
  }

  async function save() {
    if (!draft) return;
    const key = id();
    const item: Media = { id: key, kind: draft.kind, file: key + '.' + draft.extension, createdAt: Date.now() };
    setBusy(true); setStatus('');
    try {
      await saveMedia(draft.uri, item.file);
      if (await update(current => ({ ...current, media: [...current.media, item] }))) {
        discard(); setLibrary(true); setSelected(item.id); setStatus('Capture saved to your private library.');
      } else {
        await removeMedia(item.file);
        setStatus('Capture details could not be saved. Your preview is still open.');
      }
    } catch { setStatus('Capture could not be saved. Check device storage and try again with the preview open.'); }
    finally { setBusy(false); }
  }

  async function remove(item: Media) {
    setBusy(true);
    const saved = await update(current => ({
      ...current, media: current.media.filter(record => record.id !== item.id),
      profile: current.profile?.photo === item.file ? { ...current.profile, photo: undefined } : current.profile,
      posts: current.posts.map(post => post.photo === item.file ? { ...post, photo: undefined } : post),
    }));
    if (saved) {
      try { await removeMedia(item.file); setStatus('Capture deleted.'); }
      catch { setStatus('The capture was removed from view, but the file could not be deleted. Clear local data to remove it.'); }
      setSelected(undefined); setConfirm(undefined);
    }
    setBusy(false);
  }

  return <Screen title="NOVA Capture" subtitle="Capture openly and review before saving. Files stay private until you choose to export them.">
    {!!status && <Notice>{status}</Notice>}
    {draft ? <Card><Heading>Review {draft.kind}</Heading><MediaPreview kind={draft.kind} uri={draft.uri} />
      {confirmDiscard ? <Row>
        <Button label="Keep preview" tone="quiet" onPress={() => setConfirmDiscard(false)} />
        <Button label="Confirm discard" tone="danger" onPress={discard} />
      </Row> : <Row><Button label={busy ? 'Saving…' : 'Save capture'} disabled={busy} onPress={save} />
        <Button label="Discard capture" tone="danger" disabled={busy} onPress={() => setConfirmDiscard(true)} /></Row>}
    </Card> : showLibrary ? <>
      <Button label="Open recorder" onPress={() => { setLibrary(false); setStatus(''); }} />
      {!data.media.length && <Copy>No captures saved yet.</Copy>}
      {[...data.media].reverse().map(item => <Card key={item.id}>
        <Heading>{item.kind.charAt(0).toUpperCase() + item.kind.slice(1)}</Heading>
        <Copy>{new Date(item.createdAt).toLocaleString()}</Copy>
        {selected === item.id && <MediaPreview file={item.file} kind={item.kind} />}
        {confirm === item.id ? <Row>
          <Button label="Keep capture" tone="quiet" onPress={() => setConfirm(undefined)} />
          <Button label="Confirm delete capture" tone="danger" disabled={busy} onPress={() => remove(item)} />
        </Row> : <Row>
          <Button label={selected === item.id ? 'Close review' : 'Review capture'} tone="quiet" onPress={() => setSelected(selected === item.id ? undefined : item.id)} />
          <Button label="Export capture" tone="quiet" disabled={busy} onPress={async () => {
            try { await exportEvidence(item.file); }
            catch (failure) { setStatus(failure instanceof Error ? failure.message : 'Export could not be opened.'); }
          }} />
          <Button label="Delete capture" tone="danger" onPress={() => setConfirm(item.id)} />
        </Row>}
      </Card>)}
    </> : <Recorder onCapture={value => { setStatus(''); setDraft(value); }}
      openLibrary={() => setLibrary(true)} />}
  </Screen>;
}
