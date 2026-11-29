import { SharedCircle } from './shared-circle';
import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { Avatar, Chip, ChipButton, IconBox, IconButton, ListAction, Sheet, typeStyle } from '@/nova/design';
import { useEffect, useState } from 'react';
import { MediaPreview } from '@/nova/media';
import { id, type Post } from '@/nova/model';
import { pickPhoto, revokePhoto } from '@/nova/photo';
import { removeMedia, saveMedia } from '@/nova/storage';
import { useNova } from '@/nova/store';
import { Button, Card, color, Copy, Field, Heading, Notice, Row } from '@/nova/ui';

export function Circle() {
  const { data, update, cloud } = useNova();
  const [shared, setShared] = useState(false);
  const [filter, setFilter] = useState<'all' | 'support'>('all');
  const [composing, setComposing] = useState(false);
  const [draft, setDraft] = useState('');
  const [support, setSupport] = useState(false);
  const [photo, setPhoto] = useState<string>();
  const [upload, setUpload] = useState<string>();
  useEffect(() => () => { if (upload) revokePhoto(upload); }, [upload]);
  const [guidelines, setGuidelines] = useState(false);
  const [selectPhoto, setSelectPhoto] = useState(false);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const posts = [...data.posts].reverse().filter(post => !data.blockedAuthors.includes(post.author) && (filter === 'all' || post.support));

  async function publish() {
    const name = data.profile?.name;
    if (!name || !draft.trim() || busy) return;
    setBusy(true); setStatus('');
    let added: string | undefined;
    try {
      if (upload) {
        added = id() + '.jpg';
        await saveMedia(upload, added);
      }
      const post: Post = {
        id: id(), author: name, text: draft.trim(), support, photo: added ?? photo, createdAt: Date.now(),
        liked: false, reported: false, comments: [],
      };
      if (await update(current => ({ ...current, posts: [...current.posts, post] }))) {
        setDraft(''); setPhoto(undefined); setUpload(undefined); setSupport(false); setSelectPhoto(false);
        setStatus('Post saved to your local feed.');
        setComposing(false);
      } else if (added) await removeMedia(added);
    } catch { setStatus('The photo or post could not be saved.'); }
    finally { setBusy(false); }
  }

  function clearPhoto() {
    setUpload(undefined); setPhoto(undefined);
  }
  return <>
    <View style={styles.shared}><ListAction name="circle" title="Open shared Circle" detail="Choose a shared space" onPress={() => {
      if (cloud.userId) setShared(true);
      else router.push('/email-sign-in');
    }} /></View>
    {shared && cloud.userId && <SharedCircle key={cloud.userId} close={() => setShared(false)} />}
    <View style={styles.toolbar}>
      <ChipButton label="All posts" selected={filter === 'all'} onPress={() => setFilter('all')} />
      <ChipButton name="heart" label="Support" selected={filter === 'support'} onPress={() => setFilter('support')} />
      <Chip label="Local feed" />
    </View>
    <Card><Text style={typeStyle.label}>Only on this device</Text>
      <Text style={typeStyle.small}>Posts, support requests and reports are visible only on this device.</Text>
    </Card>
    {!!posts.length && <Button label="Write a post" onPress={() => setComposing(true)} />}
    {guidelines && <Sheet visible title="Community guidelines" close={() => setGuidelines(false)}>
      <Copy>Be respectful, seek consent before sharing someone else’s story or photo, and keep private contact details and precise locations out of posts. Use SOS if you need to contact someone urgently.</Copy>
    </Sheet>}
    {composing && <Sheet visible title="Create a post" close={() => { if (!busy) setComposing(false); }}>
      {!data.profile ? <Button label="Set up local profile" onPress={() => router.push('/onboarding')} /> : <>
        <Field label="What would you like to share?" multiline value={draft} maxLength={1500} onChangeText={setDraft} />
        {(upload || photo) && <MediaPreview kind="photo" uri={upload} file={upload ? undefined : photo} />}
        <Row>
          <Button label={support ? 'Support request selected' : 'Make a support request'} selected={support}
            tone={support ? 'primary' : 'quiet'} onPress={() => setSupport(!support)} />
          <Button label={selectPhoto ? 'Hide photo options' : 'Attach a photo'} tone="quiet" onPress={() => setSelectPhoto(!selectPhoto)} />
          {(upload || photo) && <Button label="Remove attachment" tone="quiet" onPress={clearPhoto} />}
        </Row>
        {selectPhoto && <Row>
          <Button label="Choose photo" tone="quiet" onPress={async () => {
            try { const uri = await pickPhoto(); if (uri) { clearPhoto(); setUpload(uri); } }
            catch { setStatus('The photo picker could not be opened.'); }
          }} />
          <Button label="Take a photo" tone="quiet" onPress={() => { setComposing(false); router.push('/capture'); }} />
          {data.media.filter(item => item.kind === 'photo').map(item => <Button key={item.id} label={'Attach ' + new Date(item.createdAt).toLocaleString()}
            tone="quiet" onPress={() => { clearPhoto(); setPhoto(item.file); }} />)}
        </Row>}
        {support && <Notice>This request stays on your device. Use SOS or trusted contacts when you need a real response.</Notice>}
        <Button label={busy ? 'Saving…' : 'Save post locally'} disabled={!draft.trim() || busy} onPress={publish} />
      </>}
      {!!status && <Notice>{status}</Notice>}
    </Sheet>}
    {!composing && !!status && <Notice>{status}</Notice>}
    {!posts.length && <View style={styles.empty}><IconBox name="circle" size={46} />
      <Text style={typeStyle.section}>{filter === 'support' ? 'No support requests' : 'Start the conversation'}</Text>
      <Text style={[typeStyle.small, { textAlign: 'center' }]}>Share an experience or save a support request.</Text>
      <ChipButton selected name="plus" label={filter === 'support' ? 'Create support request' : 'Write a post'} onPress={() => {
        setSupport(filter === 'support'); setComposing(true);
      }} />
    </View>}
    {posts.map(post => <PostCard key={post.id} post={post} />)}
    <View style={styles.guidelines}><ListAction name="heart" title="A thoughtful space"
      detail="Share with care. Keep personal details private." onPress={() => setGuidelines(true)} /></View>
    {!!data.blockedAuthors.length && <Card><Heading>Blocked profiles</Heading>
      {data.blockedAuthors.map(author => <Button key={author} label={'Unblock ' + author} tone="quiet" onPress={() => update(current => ({
        ...current, blockedAuthors: current.blockedAuthors.filter(item => item !== author),
      }))} />)}
    </Card>}
  </>;
}

function PostCard({ post }: { post: Post }) {
  const { update } = useNova();
  const [comment, setComment] = useState('');
  const [preview, setPreview] = useState(false);
  const [menu, setMenu] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [block, setBlock] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  function change(edit: (post: Post) => Post) {
    return update(current => ({ ...current, posts: current.posts.map(item => item.id === post.id ? edit(item) : item) }));
  }
  return <View style={styles.post}>
    <View style={styles.toolbar}>
      <Avatar name={post.author} />
      <View style={{ flex: 1 }}>
        <Text style={typeStyle.label}>{post.author}</Text>
        <Text style={typeStyle.small}>{new Date(post.createdAt).toLocaleString()}</Text>
      </View>
      <IconButton name="more" label="Post options" onPress={() => { setMenu(true); setBlock(false); }} />
    </View>
    {post.support && <Chip paint="coral" label="Support request" />}
    <Text style={typeStyle.body}>{post.text}</Text>
    {post.photo && <MediaPreview kind="photo" file={post.photo} />}
    <View style={styles.reactions}>
      <ChipButton name="heart" label={post.liked ? 'Supported' : 'Support'} selected={post.liked}
        onPress={() => change(item => ({ ...item, liked: !item.liked }))} />
      <ChipButton name="chat" label={post.comments.length ? post.comments.length + ' comments' : 'Comment'}
        selected={commentsOpen} onPress={() => setCommentsOpen(!commentsOpen)} />
    </View>
    {!commentsOpen && post.comments.length > 0 &&
      <Text numberOfLines={2} style={typeStyle.small}>{post.comments.at(-1)?.text}</Text>}
    {commentsOpen && <>
      {post.comments.map(item => <Text key={item.id} style={styles.comment}>{item.text}</Text>)}
      <Field label="Write a comment" value={comment} onChangeText={setComment} maxLength={500} />
      <ChipButton label="Add local comment" disabled={busy || !comment.trim()} onPress={async () => {
        setBusy(true);
        if (await change(item => ({ ...item, comments: [...item.comments, { id: id(), text: comment.trim() }] }))) setComment('');
        setBusy(false);
      }} />
    </>}
    {(notice || post.reported) && <Text style={typeStyle.small}>{notice || 'Report saved locally.'}</Text>}
    {menu && <Sheet visible title="Post options" close={() => { setMenu(false); setPreview(false); }}>
      <ChipButton name="profile" label={preview ? 'Close profile preview' : 'Preview profile'} onPress={() => setPreview(!preview)} />
      {preview && <View style={styles.toolbar}><Avatar name={post.author} /><View style={{ flex: 1 }}>
        <Heading>{post.author}</Heading><Copy>Local profile · no online verification.</Copy></View></View>}
      {!post.reported && <ChipButton name="shield" label="Report post" onPress={async () => {
        if (await change(item => ({ ...item, reported: true }))) setNotice('Report saved locally. It was not sent to a moderator.');
        setMenu(false);
      }} />}
      <ChipButton name="lock" label={block ? 'Cancel block' : 'Block profile'} onPress={() => setBlock(!block)} />
      {block && <Button label={'Confirm block ' + post.author} tone="danger" onPress={() => update(current => ({
        ...current, blockedAuthors: [...new Set([...current.blockedAuthors, post.author])],
      }))} />}
    </Sheet>}
  </View>;
}

const styles = StyleSheet.create({
  shared: { borderRadius: 16, backgroundColor: color.lavender, padding: 4 },
  guidelines: { borderRadius: 16, backgroundColor: color.surface },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 9, flexWrap: 'wrap' },
  empty: { padding: 24, alignItems: 'center', gap: 8, borderRadius: 18, backgroundColor: color.lavender },
  post: { padding: 11, gap: 8, borderRadius: 17, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface },
  reactions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, borderTopWidth: StyleSheet.hairlineWidth, borderColor: color.border, paddingTop: 6 },
  comment: { ...typeStyle.body, backgroundColor: color.background, padding: 8, borderRadius: 10 },
});
