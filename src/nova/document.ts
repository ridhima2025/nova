import { File } from 'expo-file-system';
import { mediaUri } from './storage';

export async function pickDocument() {
  const picked = await File.pickFileAsync({ mimeTypes: 'application/pdf' });
  return picked.canceled ? null : picked.result.uri;
}

export async function openDocument(file: string) {
  const document = new File(await mediaUri(file));
  if (!await File.canPreview(document)) throw new Error('No PDF viewer is available.');
  await File.preview(document, { mimeType: 'application/pdf' });
}

export function releaseDocument(_uri: string) {}
