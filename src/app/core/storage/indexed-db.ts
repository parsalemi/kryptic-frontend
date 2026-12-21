const DB_NAME = 'kryptic';
const STORE_NAME = 'keychain';
const LEGACY_KEY_ID = 'rsa-key-pair';

export interface StoredKeyPair {
  id: string;
  publicKeyPem: string;
  privateKeyPem: string;
}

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

// Only returns a pair whose public key matches the backend key; migrates the
// legacy single-user record on first read.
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
    await deleteRecord(database, LEGACY_KEY_ID);
    return migrated;
  } finally {
    database.close();
  }
}

export async function removeKeyPair(userId: string): Promise<void> {
  const database = await openDb();
  try {
    await deleteRecord(database, userId);
  } finally {
    database.close();
  }
}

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
