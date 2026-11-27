const key = (scope = 'state') => 'nova.' + scope + '.v1';

export async function readData(scope?: string) {
  return localStorage.getItem(key(scope));
}

export async function writeData(raw: string, scope?: string) {
  localStorage.setItem(key(scope), raw);
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('nova-private', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('media');
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
  });
}

async function transaction<T>(
  mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const operation = database.transaction('media', mode);
      const request = run(operation.objectStore('media'));
      operation.oncomplete = () => resolve(request.result);
      operation.onabort = () => reject(operation.error ?? new Error('Storage transaction failed.'));
    });
  } finally {
    database.close();
  }
}

export async function saveMedia(uri: string, file: string) {
  const response = await fetch(uri);
  if (!response.ok) throw new Error('Capture could not be read.');
  const blob = await response.blob();
  await transaction('readwrite', store => store.put(blob, file));
}

export async function mediaUri(file: string) {
  const blob = await transaction('readonly', store => store.get(file));
  if (!(blob instanceof Blob)) throw new Error('This capture is unavailable.');
  return URL.createObjectURL(blob);
}

export async function removeMedia(file: string) {
  await transaction('readwrite', store => store.delete(file));
}

export async function clearStorage() {
  await transaction('readwrite', store => store.clear());
  for (const name of Object.keys(localStorage)) {
    if (name === key() || /^nova\.account-[a-f0-9-]+\.v1$/i.test(name)) localStorage.removeItem(name);
  }
}

export function discardCapture(uri: string) {
  if (uri.startsWith('blob:')) URL.revokeObjectURL(uri);
}
