import { useRouter, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { openDocument, pickDocument, releaseDocument } from '@/nova/document';
import { removeMedia, saveMedia } from '@/nova/storage';
import { id, validDate, type SavedInfo } from '@/nova/model';
import { useClock } from '@/nova/reminders';
import { useNova } from '@/nova/store';
import { Button, Card, Copy, Field, Heading, Notice, Row, Screen } from '@/nova/ui';

const kinds = ['Address', 'Hotel', 'Transport', 'Document reference', 'Emergency information'];
export default function TravelInfoScreen() {
  const router = useRouter();
  const { data, update } = useNova();
  const now = useClock();
  const { kind } = useLocalSearchParams<{ kind?: string }>();
  const category = typeof kind === 'string' && kinds.includes(kind) ? kind : undefined;
  const defaultKind = category ?? kinds[0];
  const entries = category ? data.saved.filter(item => item.kind === category) : data.saved;
  const stays = category === 'Hotel' ? data.trips.filter(item => item.accommodation.trim()) : [];
  const [draft, setDraft] = useState<SavedInfo>({ id: '', title: '', kind: defaultKind, value: '' });
  const [remove, setRemove] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [attachment, setAttachment] = useState<string>();
  const [message, setMessage] = useState('');
  useEffect(() => () => { if (attachment) releaseDocument(attachment); }, [attachment]);

  async function save() {
    const reviewDate = draft.kind === 'Document reference' ? draft.reviewDate?.trim() : undefined;
    if (reviewDate && !validDate(reviewDate)) { setMessage('Enter a real review date in YYYY-MM-DD format.'); return; }
    setBusy(true); setMessage('');
    let added: string | undefined;
    const old = data.saved.find(item => item.id === draft.id)?.file;
    try {
      const item = { ...draft, id: draft.id || id(), title: draft.title.trim(), value: draft.value.trim(), reviewDate: reviewDate || undefined };
      if (attachment) {
        added = id() + '.pdf';
        await saveMedia(attachment, added);
        item.file = added;
      }
      if (await update(current => ({
        ...current, saved: draft.id ? current.saved.map(saved => saved.id === item.id ? item : saved) : [...current.saved, item],
      }))) {
        setDraft({ id: '', title: '', kind: defaultKind, value: '' });
        setAttachment(undefined);
        if (old && old !== item.file) await removeMedia(old);
      } else if (added) await removeMedia(added);
    } catch { setMessage('The document could not be saved or removed.'); }
    finally { setBusy(false); }
  }

  return <Screen title={category === 'Hotel' ? 'Saved accommodation' : category === 'Document reference' ? 'Travel documents' : 'Saved travel information'} subtitle="Your own references are stored offline on this device.">
    {category && <Button label="View all saved information" tone="quiet" onPress={() => router.push('/travel-info')} />}
    {stays.map(trip => <Card key={trip.id}><Heading>{trip.destination}</Heading><Copy>{trip.accommodation}</Copy>
      <Button label="Open trip planner" tone="quiet" onPress={() => router.push('/trips')} /></Card>)}
    <Card><Heading>{draft.id ? 'Edit reference' : 'Add reference'}</Heading>
      <Row>{(category ? [category] : kinds).map(kind => <Button key={kind} label={kind} selected={draft.kind === kind}
        tone={draft.kind === kind ? 'primary' : 'quiet'} onPress={() => { setAttachment(undefined); setDraft({ ...draft, kind, file: kind === 'Document reference' ? draft.file : undefined }); }} />)}</Row>
      <Field label="Title" value={draft.title} maxLength={100} onChangeText={title => setDraft({ ...draft, title })} />
      <Field label="Details" value={draft.value} maxLength={2000} multiline onChangeText={value => setDraft({ ...draft, value })} />
      {draft.kind === 'Document reference' && <Field label="Review or expiry date (YYYY-MM-DD)"
        value={draft.reviewDate ?? ''} maxLength={10} onChangeText={reviewDate => setDraft({ ...draft, reviewDate })} />}
      {draft.kind === 'Document reference' && <Row>
        <Button label={attachment || draft.file ? 'Replace PDF' : 'Attach PDF'} tone="quiet" onPress={async () => {
          try { const uri = await pickDocument(); if (uri) setAttachment(uri); }
          catch { setMessage('The PDF picker could not open.'); }
        }} />
        {(attachment || draft.file) && <Button label="Remove PDF attachment" tone="quiet" onPress={() => {
          setAttachment(undefined); setDraft({ ...draft, file: undefined });
        }} />}
      </Row>}
      {attachment && <Copy>PDF ready to save privately.</Copy>}
      <Copy>Only store documents you need offline. Avoid storing passwords.</Copy>
      <Row><Button label="Save reference" disabled={busy || (!draft.value.trim() && !draft.file && !attachment) || !draft.title.trim()} onPress={save} />
        {(draft.id || attachment) && <Button label="Cancel edit" tone="quiet" onPress={() => {
          setDraft({ id: '', title: '', kind: defaultKind, value: '' }); setAttachment(undefined);
        }} />}
      </Row>
    </Card>
    {!!message && <Notice>{message}</Notice>}
    {!entries.length && !stays.length && <Copy>No references saved.</Copy>}
    {entries.map(item => <Card key={item.id}><Heading>{item.title}</Heading><Copy>{item.kind} · Your saved information</Copy><Copy>{item.value}</Copy>
      {item.reviewDate && <Copy>{new Date(item.reviewDate + 'T23:59:59').getTime() < now ? 'Review overdue' : 'Review by'} · {item.reviewDate}</Copy>}
      {item.file && <Button label="Open saved PDF" tone="quiet" onPress={() => {
        if (item.file) openDocument(item.file).catch(() => setMessage('The saved document could not be opened.'));
      }} />}
      {remove === item.id ? <Row>
        <Button label="Keep reference" tone="quiet" onPress={() => setRemove(undefined)} />
        <Button label="Confirm delete reference" tone="danger" onPress={async () => {
          if (await update(current => ({ ...current, saved: current.saved.filter(saved => saved.id !== item.id) }))) {
            setRemove(undefined);
            if (item.file) await removeMedia(item.file).catch(() => setMessage('The reference was removed, but the PDF could not be deleted.'));
            if (draft.id === item.id) { setDraft({ id: '', title: '', kind: defaultKind, value: '' }); setAttachment(undefined); }
          }
        }} />
      </Row> : <Row>
        <Button label="Edit reference" tone="quiet" onPress={() => { setDraft(item); setAttachment(undefined); }} />
        <Button label="Delete reference" tone="danger" onPress={() => setRemove(item.id)} />
      </Row>}
    </Card>)}
  </Screen>;
}
