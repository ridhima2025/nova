import { File } from 'expo-file-system';

export async function pickPhoto(): Promise<string | null> {
  const picked = await File.pickFileAsync({ mimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/heic'] });
  return picked.canceled ? null : picked.result.uri;
}

export function revokePhoto(_uri: string) {}
