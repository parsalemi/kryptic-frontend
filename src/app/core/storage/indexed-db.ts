/**
 * Thin promise-based wrapper around IndexedDB.
 *
 * Used to persist the user's RSA private key client-side so messages can be
 * decrypted after a page refresh. The private key never leaves the browser;
 * only the public key is sent to the backend at registration.
 *
 * Store: keychain (keyPath: id)
 *   id: userId            -> { id, publicKeyPem, privateKeyPem }
 *   id: 'rsa-key-pair'    -> legacy single-user record (migrated on read)
 *
 * Keying by user id matters: two accounts used in the same browser must not
 * overwrite each other's private key.
 */
const DB_NAME = 'kryptic';
const STORE_NAME = 'keychain';
const LEGACY_KEY_ID = 'rsa-key-pair';

export interface StoredKeyPair {
  id: string;
  publicKeyPem: string;
  privateKeyPem: string;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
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
}

function readRecord(
  database: IDBDatabase,
  id: string,
): Promise<StoredKeyPair | null> {
  return new Promise((resolve, reject) => {
    const tx = database.transaction(STORE_NAME, 'readonly');
    const request = tx.objectStore(STORE_NAME).get(id);
    request.onsuccess = () => resolve((request.result as StoredKeyPair) ?? null);
    request.onerror = () => reject(request.error);
  });
}

function putRecord(database: IDBDatabase, record: StoredKeyPair): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = database.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** Persist a user's RSA key pair. */
export async function saveKeyPair(
  userId: string,
  publicKeyPem: string,
  privateKeyPem: string,
): Promise<void> {
  const database = await openDb();
  try {
    await putRecord(database, { id: userId, publicKeyPem, privateKeyPem });
  } finally {
    database.close();
  }
}

/**
 * Load a user's RSA key pair, or null if none exists.
 *
 * If only the legacy single-user record exists and it matches the user's
 * public key, it is migrated to a per-user record automatically.
 */
export async function loadKeyPair(
  userId: string,
  expectedPublicKeyPem?: string,
): Promise<StoredKeyPair | null> {
  if (typeof indexedDB === 'undefined') {
    return null;
  }

  const database = await openDb();
  try {
    const record = await readRecord(database, userId);
    if (record) {
      return record;
    }

    const legacy = await readRecord(database, LEGACY_KEY_ID);
    if (!legacy) {
      return null;
    }
    if (expectedPublicKeyPem && legacy.publicKeyPem !== expectedPublicKeyPem) {
      return null;
    }

    await putRecord(database, {
      id: userId,
      publicKeyPem: legacy.publicKeyPem,
      privateKeyPem: legacy.privateKeyPem,
    });
    return legacy;
  } finally {
    database.close();
  }
}

/** Remove a user's stored key pair. */
export async function clearKeyPair(userId: string): Promise<void> {
  const database = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = database.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(userId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    database.close();
  }
}
