import { Directory, File, Paths } from 'expo-file-system';

const folder = () => new Directory(Paths.document, 'nova-private');

function ensureFolder() {
  const directory = folder();
  directory.create({ idempotent: true, intermediates: true });
  return directory;
}

export async function readData(scope = 'state') {
  const directory = folder();
  const current = new File(directory, scope + '.json');
  const backup = new File(directory, scope + '.previous.json');
  for (const file of [current, backup]) {
    if (!file.exists) continue;
    try {
      const raw = await file.text();
      JSON.parse(raw);
      return raw;
    } catch {
      if (file === backup) throw new Error('NOVA could not read its saved data.');
    }
  }
  if (current.exists) throw new Error('NOVA could not read its saved data.');
  return null;
}

export async function writeData(raw: string, scope = 'state') {
  const directory = ensureFolder();
  const current = new File(directory, scope + '.json');
  const pending = new File(directory, scope + '.pending.json');
  const backup = new File(directory, scope + '.previous.json');
  pending.create({ overwrite: true });
  await pending.write(raw);
  if (current.exists) {
    if (backup.exists) backup.delete();
    await current.move(backup);
  }
  await pending.move(new File(directory, scope + '.json'));
}

export async function saveMedia(uri: string, file: string) {
  const target = new File(ensureFolder(), file);
  await new File(uri).copy(target);
}

export async function mediaUri(file: string) {
  const item = new File(folder(), file);
  if (!item.exists) throw new Error('This capture is unavailable.');
  return item.uri;
}

export async function removeMedia(file: string) {
  const item = new File(folder(), file);
  if (item.exists) item.delete();
}

export async function clearStorage() {
  const directory = folder();
  if (directory.exists) directory.delete();
}

export function discardCapture(uri: string) {
  const file = new File(uri);
  if (file.uri.startsWith(Paths.cache.uri.replace(/\/$/, '') + '/') && file.exists) file.delete();
}
