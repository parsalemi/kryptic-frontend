/**
 * Thin promise-based wrapper around IndexedDB.
 *
 * Used to persist the user's RSA private key client-side so messages can be
 * decrypted after a page refresh. The private key never leaves the browser;
 * only the public key is sent to the backend at registration.
 *
 * Store: keychain
 *   key:   'rsa-key-pair'
 *   value: { publicKeyPem: string, privateKeyPem: string }
 */
const DB_NAME = 'kryptic';
const STORE_NAME = 'keychain';
const KEY_ID = 'rsa-key-pair';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) {
    return dbPromise;
  }
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available in this environment'));
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
    request.onupgradeneeded = (event) => {
      const database = (event.target as IDBOpenDBRequest).result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
  });
  return dbPromise;
}

/** Persist the RSA key pair. Returns a promise that resolves once written. */
export async function saveKeyPair(
  publicKeyPem: string,
  privateKeyPem: string,
): Promise<void> {
  const database = await openDb();
  return new Promise((resolve, reject) => {
    const tx = database.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const request = store.put({ id: KEY_ID, publicKeyPem, privateKeyPem });
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    tx.oncomplete = () => database.close();
  });
}

/** Load the stored RSA key pair, or null if none exists. */
export async function loadKeyPair(): Promise<
  { publicKeyPem: string; privateKeyPem: string } | null
> {
  if (typeof indexedDB === 'undefined') {
    return null;
  }
  const database = await openDb();
  return new Promise((resolve, reject) => {
    const tx = database.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const request = store.get(KEY_ID);
    request.onsuccess = () => {
      resolve(request.result ?? null);
      database.close();
    };
    request.onerror = () => {
      reject(request.error);
      database.close();
    };
  });
}

/** Remove the stored key pair (logout). */
export async function clearKeyPair(): Promise<void> {
  const database = await openDb();
  return new Promise((resolve, reject) => {
    const tx = database.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const request = store.delete(KEY_ID);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    tx.oncomplete = () => database.close();
  });
}
