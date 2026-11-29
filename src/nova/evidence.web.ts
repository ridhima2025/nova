import { mediaUri } from './storage';

export async function exportEvidence(file: string) {
  const url = await mediaUri(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
