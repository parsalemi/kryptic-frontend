/**
 * Thin promise-based wrapper around IndexedDB.
 *
 * Used to persist the user's RSA private key client-side so messages can be
 * decrypted after a page refresh. The private key never leaves the browser;
 * only the public key is sent to the backend at registration (or when the user
 * deliberately generates a new pair on the account page).
 *
 * Store: keychain (keyPath: id)
 *   id: userId            -> { id, publicKeyPem, privateKeyPem }
 *   id: 'rsa-key-pair'    -> legacy single-user record (migrated on read)
 *
 * Keying by user id matters: two accounts used in the same browser must not
 * overwrite each other's private key.
 *
 * A stored key pair is only usable when its public half matches the public key
 * the backend currently holds for that user. `loadKeyPair` enforces that, so a
 * stale pair (left over from an old install) is never silently used to try to
 * decrypt messages that were encrypted for a different key.
 */
const DB_NAME = 'kryptic';
const STORE_NAME = 'keychain';
const LEGACY_KEY_ID = 'rsa-key-pair';

export interface StoredKeyPair {
  id: string;
  publicKeyPem: string;
  privateKeyPem: string;
}

/**
 * Compare two PEM keys ignoring headers, line endings and whitespace.
 * `null`/`''` never match.
 */
export function publicKeysMatch(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  if (!a || !b) {
    return false;
  }
  return normalisePem(a) === normalisePem(b);
}

function normalisePem(pem: string): string {
  return pem.replace(/-----[^-]+-----/g, '').replace(/\s/g, '');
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

function deleteRecord(database: IDBDatabase, id: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = database.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** Persist a user's RSA key pair, replacing any previous pair for that user. */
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
 * Load a user's RSA key pair, or null if none exists (or if it does not match
 * `expectedPublicKeyPem`, i.e. the backend has since replaced the key).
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
      if (
        expectedPublicKeyPem &&
        !publicKeysMatch(record.publicKeyPem, expectedPublicKeyPem)
      ) {
        return null;
      }
      return record;
    }

    const legacy = await readRecord(database, LEGACY_KEY_ID);
    if (!legacy) {
      return null;
    }
    if (
      expectedPublicKeyPem &&
      !publicKeysMatch(legacy.publicKeyPem, expectedPublicKeyPem)
    ) {
      return null;
    }

    const migrated: StoredKeyPair = {
      id: userId,
      publicKeyPem: legacy.publicKeyPem,
      privateKeyPem: legacy.privateKeyPem,
    };
    await putRecord(database, migrated);
    // The single-user record is no longer needed once copied.
    await deleteRecord(database, LEGACY_KEY_ID);
    return migrated;
  } finally {
    database.close();
  }
}

/**
 * Delete a user's stored key pair (per-user record only).
 *
 * Used when replacing a key pair fails halfway through, so the browser never
 * keeps a private key the backend does not know about.
 */
export async function removeKeyPair(userId: string): Promise<void> {
  const database = await openDb();
  try {
    await deleteRecord(database, userId);
  } finally {
    database.close();
  }
}

/**
 * Delete the legacy single-user record when it belongs to the given public key.
 * Without an expected key nothing is deleted, so a legacy record that belongs
 * to a different account is left alone.
 */
export async function removeLegacyKeyPair(
  expectedPublicKeyPem?: string,
): Promise<void> {
  if (!expectedPublicKeyPem) {
    return;
  }
  const database = await openDb();
  try {
    const legacy = await readRecord(database, LEGACY_KEY_ID);
    if (legacy && publicKeysMatch(legacy.publicKeyPem, expectedPublicKeyPem)) {
      await deleteRecord(database, LEGACY_KEY_ID);
    }
  } finally {
    database.close();
  }
}
