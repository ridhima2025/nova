import { File } from 'expo-file-system';
import { prepareJpeg } from './jpeg';

export async function communityImage(uri: string) {
  const file = new File(uri);
  if (file.size > 120_000) throw new Error('Choose a JPEG under 120 KB.');
  return prepareJpeg(await file.bytes());
}
