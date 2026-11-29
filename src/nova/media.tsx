import { Avatar } from './design';
import { useEffect, useState } from 'react';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { File } from 'expo-file-system';
import { Image } from 'react-native';
import { mediaUri } from './storage';
import { Button, Copy } from './ui';
import type { Media } from './model';

type PreviewProps = { file?: string; uri?: string; kind: Media['kind']; avatarLabel?: string };

export function MediaPreview(props: PreviewProps) {
  return <Preview key={JSON.stringify([props.file, props.uri])} {...props} />;
}

function Preview({ file, uri, kind, avatarLabel }: PreviewProps) {
  const [source, setSource] = useState(uri);
  const [error, setError] = useState(false);
  useEffect(() => {
    let alive = true;
    if (file) mediaUri(file).then(value => { if (alive) setSource(value); }).catch(() => { if (alive) setError(true); });
    return () => { alive = false; };
  }, [file, uri]);
  if (avatarLabel && (error || !source)) return <Avatar name={avatarLabel} size={60} />;
  if (error) return <Copy>This file could not be opened.</Copy>;
  if (!source) return <Copy>Opening capture…</Copy>;
  if (kind === 'audio') return <AudioPreview source={source} />;
  if (kind === 'video') return <Button label="Open video preview"
    tone="quiet" onPress={async () => {
      try {
        const item = new File(source);
        if (!await File.canPreview(item)) throw new Error('Unsupported media preview.');
        await File.preview(item);
      } catch { setError(true); }
    }} />;
  return <Image accessibilityLabel="Saved photo" source={{ uri: source }}
    style={avatarLabel ? { width: 60, height: 60, borderRadius: 30 } : { width: '100%', height: 220, borderRadius: 14 }} resizeMode={avatarLabel ? 'cover' : 'contain'} onError={() => setError(true)} />;
}

function AudioPreview({ source }: { source: string }) {
  const player = useAudioPlayer(source);
  const status = useAudioPlayerStatus(player);
  const [error, setError] = useState(false);
  return <>
    <Button label={status.playing ? 'Pause audio' : 'Play audio'} tone="quiet" onPress={async () => {
      setError(false);
      try {
        if (status.playing) { player.pause(); return; }
        if (!status.isLoaded) throw new Error('Audio is unavailable.');
        if (status.didJustFinish || status.currentTime >= status.duration) await player.seekTo(0);
        player.play();
      } catch { setError(true); }
    }} />
    {error && <Copy>Audio could not play. Try again or export the saved file to a compatible player.</Copy>}
  </>;
}
