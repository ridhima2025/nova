import { Image } from 'react-native';
import { communityImage } from '@/nova/community-image';
import { pickPhoto, revokePhoto } from '@/nova/photo';
import { useEffect, useRef, useState } from 'react';
import { useNova } from '@/nova/store';
import { Avatar, Chip, Sheet } from '@/nova/design';
import { Button, Card, Copy, Field, Heading, Notice, Row } from '@/nova/ui';

type Post = {
  id: string; author_id: string; display_name: string; body: string; support: boolean;
  has_image: boolean; reacted: boolean; reactions: number; comments: { id: string; display_name: string; body: string }[];
};

export function SharedCircle({ close }: { close: () => void }) {
  const { cloud, data } = useNova();
  const [posts, setPosts] = useState<Post[]>([]);
  const [blocks, setBlocks] = useState<string[]>([]);
  const [image, setImage] = useState<string>();
  const [loadedImages, setLoadedImages] = useState<Record<string, string>>({});
  const [name, setName] = useState(data.profile?.name ?? '');
  const [body, setBody] = useState('');
  const [comment, setComment] = useState('');
  const [remove, setRemove] = useState<string>();
  const [loaded, setLoaded] = useState(false);
  const [active, setActive] = useState<string>();
  const [support, setSupport] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const locked = useRef(false);
  const service = useRef(cloud.community);
  useEffect(() => { service.current = cloud.community; }, [cloud.community]);

  useEffect(() => {
    if (!cloud.userId) return;
    let mounted = true;
    async function poll() {
      if (locked.current) return;
      try {
        const next = await service.current<Post[]>('feed');
        if (mounted && !locked.current) { setPosts(next); setLoaded(true); }
      } catch {
        if (mounted && !locked.current) setMessage('Shared Circle could not refresh. Your private drafts remain available.');
      }
    }
    void poll();
    const interval = setInterval(() => { void poll(); }, 20_000);
    return () => { mounted = false; clearInterval(interval); };
  }, [cloud.userId]);

  async function run(action: string, payload?: Record<string, unknown>, success?: string) {
    if (locked.current) return;
    locked.current = true; setBusy(true); setMessage('');
    try {
      const result = await cloud.community<unknown>(action, payload);
      if (action === 'publish') { setBody(''); setImage(undefined); }
      if (action === 'comment') setComment('');
      if (action === 'delete') setRemove(undefined);
      if (action === 'blocks' && Array.isArray(result)) setBlocks(result);
      else if (action === 'image') {
        if (typeof result === 'string' && typeof payload?.post === 'string') {
          const post = payload.post;
          setLoadedImages(items => ({ ...items, [post]: result }));
        }
      } else {
        if (action === 'block') setLoadedImages({});
        if (action === 'unblock') setBlocks(items => items.filter(id => id !== payload?.user));
        if (success) setMessage(success);
        try { setPosts(await cloud.community<Post[]>('feed')); setLoaded(true); }
        catch { setMessage((success ? success + ' ' : '') + 'Feed refresh failed. Try refreshing again.'); }
      }
    } catch { setMessage('Circle could not complete that action. Check your connection and try again.'); }
    finally { locked.current = false; setBusy(false); }
  }

  return <Sheet visible title="Shared Circle" close={close}>
    <Copy>Signed-in NOVA members can read shared posts. Avoid sharing personal contact details, precise locations, or private evidence.</Copy>
    <Chip label="Identity verification unavailable" />
    <Copy>Respect others’ privacy. Report harassment, threats or personal information shared without permission.</Copy>
    <Field label="Public display name" value={name} onChangeText={setName} maxLength={60} />
    <Field label="Shared post" value={body} onChangeText={setBody} maxLength={1500} multiline />
    {image && <Image accessibilityLabel="Selected shared image" source={{ uri: image }} style={{ height: 120, borderRadius: 12 }} resizeMode="contain" />}
    <Row><Button label={image ? 'Remove selected image' : 'Choose JPEG to share'} tone="quiet" disabled={busy} onPress={async () => {
      if (image) { setImage(undefined); return; }
      let uri: string | null = null;
      try { uri = await pickPhoto(); if (uri) setImage(await communityImage(uri)); }
      catch (error) { setMessage(error instanceof Error ? error.message : 'Could not prepare the image.'); }
      finally { if (uri) revokePhoto(uri); }
    }} /></Row>
    <Row><Button label={support ? 'Support request selected' : 'Request support'} tone="quiet" selected={support} onPress={() => setSupport(!support)} />
      <Button label="Publish to members" disabled={busy || !name.trim() || !body.trim()} onPress={() =>
        run('publish', { name, body, support, image }, 'Post published.')} /></Row>
    <Row><Button label="Refresh feed" tone="quiet" disabled={busy} onPress={() => run('feed')} />
      <Button label="Manage blocks" tone="quiet" disabled={busy} onPress={() => run('blocks', undefined, 'Blocks loaded.')} /></Row>
    {blocks.map((id, index) => <Button key={id} label={'Unblock member ' + (index + 1)} tone="quiet"
      disabled={busy} onPress={() => run('unblock', { user: id })} />)}
    {!!message && <Notice>{message}</Notice>}
    {!loaded && !message && <Copy>Loading shared posts…</Copy>}
    {loaded && !posts.length && <Copy>No shared posts to display.</Copy>}
    {posts.map(post => <Card key={post.id}>
      <Row><Avatar name={post.display_name} /><Heading>{post.display_name}</Heading></Row>
      {post.support && <Chip label="Support request" />}
      <Copy>{post.body}</Copy>
      {loadedImages[post.id] ? <Image accessibilityLabel="Shared post photo" source={{ uri: loadedImages[post.id] }}
        style={{ height: 160, borderRadius: 12 }} resizeMode="contain" /> :
        post.has_image && <Button label="Load shared photo" tone="quiet" disabled={busy} onPress={() => run('image', { post: post.id })} />}
      <Row>
        <Button label={'Support · ' + post.reactions} tone="quiet" selected={post.reacted} disabled={busy}
          onPress={() => run('react', { post: post.id, active: !post.reacted })} />
        <Button label="Comments and options" tone="quiet" onPress={() => { setComment(''); setActive(active === post.id ? undefined : post.id); }} />
      </Row>
      {active === post.id && <>
        {post.comments.map(item => <Copy key={item.id}>{item.display_name}: {item.body}</Copy>)}
        <Field label="Shared comment" value={comment} onChangeText={setComment} maxLength={500} />
        <Row><Button label="Post comment" disabled={busy || !comment.trim() || !name.trim()} onPress={() =>
          run('comment', { post: post.id, name, body: comment }, 'Comment posted.')} />
          {post.author_id === cloud.userId ? (remove === post.id ? <>
            <Button label="Keep post" tone="quiet" disabled={busy} onPress={() => setRemove(undefined)} />
            <Button label="Confirm removal" tone="danger" disabled={busy} onPress={() => run('delete', { post: post.id }, 'Post removed.')} />
          </> : <Button label="Remove own post" tone="danger" disabled={busy} onPress={() => setRemove(post.id)} />) : <>
            <Button label="Report post" tone="quiet" disabled={busy} onPress={() => run('report', { post: post.id }, 'Report recorded for review.')} />
            <Button label="Block member" tone="quiet" disabled={busy} onPress={() => run('block', { post: post.id }, 'Member blocked.')} />
          </>}
        </Row>
      </>}
    </Card>)}
  </Sheet>;
}
