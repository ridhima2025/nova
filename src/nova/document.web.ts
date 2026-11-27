import { mediaUri } from './storage';

export async function pickDocument(): Promise<string | null> {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/pdf';
    input.oncancel = () => resolve(null);
    input.onchange = () => {
      const file = input.files?.[0];
      resolve(file?.type === 'application/pdf' ? URL.createObjectURL(file) : null);
    };
    input.click();
  });
}

export async function openDocument(file: string) {
  const uri = await mediaUri(file);
  const link = document.createElement('a');
  link.href = uri;
  link.download = 'nova-travel-document.pdf';
  link.click();
  setTimeout(() => URL.revokeObjectURL(uri), 10_000);
}

export function releaseDocument(uri: string) {
  URL.revokeObjectURL(uri);
}
