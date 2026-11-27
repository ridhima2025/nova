import { Avatar } from './design';
import { useEffect, useState } from 'react';
import { File } from 'expo-file-system';
import { Image } from 'react-native';
import { mediaUri } from './storage';
import { Button, Copy } from './ui';
import type { Media } from './model';

export function MediaPreview({ file, uri, kind, avatarLabel }: { file?: string; uri?: string; kind: Media['kind']; avatarLabel?: string }) {
  const [source, setSource] = useState(uri);
  const [error, setError] = useState(false);
  useEffect(() => {
    let alive = true;
    setSource(uri);
    setError(false);
    if (file) mediaUri(file).then(value => { if (alive) setSource(value); }).catch(() => { if (alive) setError(true); });
    return () => { alive = false; };
  }, [file, uri]);
  if (avatarLabel && (error || !source)) return <Avatar name={avatarLabel} size={60} />;
  if (error) return <Copy>This file could not be opened.</Copy>;
  if (!source) return <Copy>Opening capture…</Copy>;
  if (kind !== 'photo') return <Button label={kind === 'audio' ? 'Play audio preview' : 'Play video preview'}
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
