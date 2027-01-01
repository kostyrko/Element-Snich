// Videos and pictures, which are too big for Chrome's storage for settings. They stay on this
// computer. Only the extension's own pages and its background script can open this.

const STORE = "files";

function open(): Promise<IDBDatabase> {
  return new Promise((done, fail) => {
    const request = indexedDB.open("element-snitch", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => done(request.result);
    request.onerror = () => fail(request.error);
  });
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>) {
  const database = await open();
  try {
    return await new Promise<T>((done, fail) => {
      const transaction = database.transaction(STORE, mode);
      const request = work(transaction.objectStore(STORE));
      // Only now is it really on the disk.
      transaction.oncomplete = () => done(request.result);
      transaction.onerror = transaction.onabort = () => fail(transaction.error);
    });
  } finally {
    database.close();
  }
}

export const VIDEO = "video";
/** The picture of a finding. */
export const pictureOf = (id: string) => `picture:${id}`;

export const readFile = (name: string) =>
  run<Blob | undefined>("readonly", (store) => store.get(name));
export const writeFile = (name: string, file: Blob) =>
  run("readwrite", (store) => store.put(file, name));
export const listFiles = () => run("readonly", (store) => store.getAllKeys());
export const deleteFile = (name: string) => run("readwrite", (store) => store.delete(name));
