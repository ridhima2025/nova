import { prepareJpeg } from './jpeg';

export async function communityImage(uri: string) {
  const response = await fetch(uri);
  const image = await response.blob();
  if (image.size > 120_000) throw new Error('Choose a JPEG under 120 KB.');
  return prepareJpeg(new Uint8Array(await image.arrayBuffer()));
}
