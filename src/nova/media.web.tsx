import { Avatar } from './design';
import { createElement, useEffect, useState } from 'react';
import { mediaUri } from './storage';
import { Copy } from './ui';
import type { Media } from './model';

export function MediaPreview({ file, uri, kind, avatarLabel }: { file?: string; uri?: string; kind: Media['kind']; avatarLabel?: string }) {
  const [source, setSource] = useState(uri);
  const [error, setError] = useState(false);
  useEffect(() => {
    let alive = true;
    let objectUrl: string | undefined;
    setSource(uri);
    setError(false);
    if (file) mediaUri(file).then(value => {
      if (!alive) { URL.revokeObjectURL(value); return; }
      objectUrl = value;
      setSource(value);
    }).catch(() => { if (alive) setError(true); });
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file, uri]);
  if (avatarLabel && (error || !source)) return <Avatar name={avatarLabel} size={60} />;
  if (error) return <Copy>This file could not be opened.</Copy>;
  if (!source) return <Copy>Opening capture…</Copy>;
  return createElement(kind === 'photo' ? 'img' : kind, {
    src: source, controls: kind !== 'photo', alt: kind === 'photo' ? 'Saved photo' : undefined,
    style: avatarLabel ? { width: 60, height: 60, borderRadius: 30, objectFit: 'cover' } : { width: '100%', maxHeight: 340, objectFit: 'contain', borderRadius: 14 },
    onError: () => setError(true),
  });
}
