import type { NovelBundle } from '../types/novel';

const DB_NAME = 'bunkotaller_db';
const DB_VERSION = 1;
export const STORE_COVERS = 'covers';
export const STORE_MANUSCRIPTS = 'manuscripts';

export interface CoverRecord {
  novelId: string;
  blob: Blob;
  mimeType: string;
  size: number;
  updatedAt: number;
}

export interface ManuscriptRecord {
  key: string;
  bundles: NovelBundle[];
  updatedAt: number;
}

let dbPromise: Promise<IDBDatabase> | null = null;

export function formatRealError(err: unknown, fallback = 'Error desconocido'): string {
  if (err instanceof Error) {
    const name = err.name || 'Error';
    const message = err.message || fallback;
    if (message.startsWith(`${name}:`)) {
      return message;
    }
    return `${name}: ${message}`;
  }
  if (err && typeof err === 'object') {
    const rec = err as { name?: unknown; message?: unknown };
    const name = typeof rec.name === 'string' && rec.name ? rec.name : 'Error';
    const message = typeof rec.message === 'string' && rec.message ? rec.message : fallback;
    return `${name}: ${message}`;
  }
  const text = typeof err === 'string' ? err.trim() : '';
  return text || fallback;
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    const err = new Error('Formato de imagen data URL inválido para migración.');
    err.name = 'InvalidDataUrlError';
    throw err;
  }
  const header = dataUrl.slice(0, commaIdx);
  const base64 = dataUrl.slice(commaIdx + 1);
  const mimeMatch = header.match(/data:([^;]+);base64/i);
  const mimeType = mimeMatch?.[1] || 'image/jpeg';

  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

function openDb(): Promise<IDBDatabase> {
  if (typeof window === 'undefined' || !window.indexedDB) {
    const err = new Error('IndexedDB no está disponible en este navegador o contexto.');
    err.name = 'IndexedDBUnavailableError';
    return Promise.reject(err);
  }

  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_COVERS)) {
        db.createObjectStore(STORE_COVERS, { keyPath: 'novelId' });
      }
      if (!db.objectStoreNames.contains(STORE_MANUSCRIPTS)) {
        db.createObjectStore(STORE_MANUSCRIPTS, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      db.onclose = () => {
        dbPromise = null;
      };
      resolve(db);
    };

    request.onerror = () => {
      dbPromise = null;
      reject(
        request.error ??
          Object.assign(new Error('No se pudo abrir la base de datos IndexedDB.'), {
            name: 'IndexedDBOpenError',
          }),
      );
    };

    request.onblocked = () => {
      dbPromise = null;
      reject(
        Object.assign(
          new Error('La base de datos IndexedDB está bloqueada por otra pestaña.'),
          { name: 'IndexedDBBlockedError' },
        ),
      );
    };
  });

  return dbPromise;
}

export async function idbGet<T>(storeName: string, key: IDBValidKey): Promise<T | undefined> {
  const db = await openDb();
  return new Promise<T | undefined>((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () =>
      reject(
        req.error ??
          Object.assign(new Error(`Error al leer de ${storeName}.`), {
            name: 'IndexedDBReadError',
          }),
      );
    tx.onerror = () =>
      reject(
        tx.error ??
          Object.assign(new Error(`Transacción de lectura fallida en ${storeName}.`), {
            name: 'IndexedDBTransactionError',
          }),
      );
  });
}

export async function idbPut<T>(storeName: string, value: T): Promise<void> {
  const db = await openDb();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const req = store.put(value);
    req.onerror = () =>
      reject(
        req.error ??
          Object.assign(new Error(`Error al escribir en ${storeName}.`), {
            name: 'IndexedDBWriteError',
          }),
      );
    tx.oncomplete = () => resolve();
    tx.onerror = () =>
      reject(
        tx.error ??
          Object.assign(new Error(`Transacción de escritura fallida en ${storeName}.`), {
            name: 'IndexedDBTransactionError',
          }),
      );
    tx.onabort = () =>
      reject(
        tx.error ??
          Object.assign(new Error(`Transacción cancelada en ${storeName}.`), {
            name: 'IndexedDBAbortError',
          }),
      );
  });
}

export async function idbDelete(storeName: string, key: IDBValidKey): Promise<void> {
  const db = await openDb();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const req = store.delete(key);
    req.onerror = () =>
      reject(
        req.error ??
          Object.assign(new Error(`Error al eliminar de ${storeName}.`), {
            name: 'IndexedDBDeleteError',
          }),
      );
    tx.oncomplete = () => resolve();
    tx.onerror = () =>
      reject(
        tx.error ??
          Object.assign(new Error(`Transacción de borrado fallida en ${storeName}.`), {
            name: 'IndexedDBTransactionError',
          }),
      );
    tx.onabort = () =>
      reject(
        tx.error ??
          Object.assign(new Error(`Transacción de borrado cancelada en ${storeName}.`), {
            name: 'IndexedDBAbortError',
          }),
      );
  });
}

export async function idbPutCover(novelId: string, blob: Blob): Promise<CoverRecord> {
  const record: CoverRecord = {
    novelId,
    blob,
    mimeType: blob.type || 'image/jpeg',
    size: blob.size,
    updatedAt: Date.now(),
  };
  await idbPut<CoverRecord>(STORE_COVERS, record);

  // Verify the blob was stored and can be read back intact
  const verified = await idbGet<CoverRecord>(STORE_COVERS, novelId);
  if (
    !verified ||
    !(verified.blob instanceof Blob) ||
    verified.blob.size !== blob.size ||
    verified.blob.size === 0
  ) {
    const err = new Error(
      'La portada se escribió en IndexedDB pero no superó la comprobación de lectura.',
    );
    err.name = 'IndexedDBVerificationError';
    throw err;
  }

  return verified;
}

export async function idbGetCover(novelId: string): Promise<CoverRecord | null> {
  const record = await idbGet<CoverRecord>(STORE_COVERS, novelId);
  if (!record || !(record.blob instanceof Blob) || record.blob.size === 0) {
    return null;
  }
  return record;
}

export async function idbDeleteCover(novelId: string): Promise<void> {
  await idbDelete(STORE_COVERS, novelId);
}

function summarizeBundles(bundles: NovelBundle[]): string {
  return JSON.stringify(
    bundles.map((b) => [
      b.novel?.id ?? '',
      Array.isArray(b.chapters) ? b.chapters.length : 0,
      Array.isArray(b.chapters)
        ? b.chapters.reduce((s, ch) => s + (ch?.wordCount ?? 0), 0)
        : 0,
      Array.isArray(b.characters) ? b.characters.length : 0,
      Array.isArray(b.world) ? b.world.length : 0,
    ]),
  );
}

export async function idbPutManuscripts(
  key: string,
  bundles: NovelBundle[],
): Promise<ManuscriptRecord> {
  const record: ManuscriptRecord = {
    key,
    bundles,
    updatedAt: Date.now(),
  };
  await idbPut<ManuscriptRecord>(STORE_MANUSCRIPTS, record);
  return record;
}

export async function idbGetManuscripts(key: string): Promise<ManuscriptRecord | null> {
  const record = await idbGet<ManuscriptRecord>(STORE_MANUSCRIPTS, key);
  if (!record || !Array.isArray(record.bundles)) {
    return null;
  }
  return record;
}

export async function idbDeleteManuscripts(key: string): Promise<void> {
  await idbDelete(STORE_MANUSCRIPTS, key);
}

/**
 * Safely migrates a legacy localStorage cover dataURL into IndexedDB as a Blob.
 * Only removes the legacy localStorage key AFTER verifying the stored Blob reads back intact.
 */
export async function migrateLegacyCoverKey(
  novelId: string,
  legacyLocalStorageKey: string,
): Promise<CoverRecord | null> {
  let legacyDataUrl: string | null = null;
  try {
    legacyDataUrl = window.localStorage.getItem(legacyLocalStorageKey);
  } catch {
    return null;
  }
  if (!legacyDataUrl) return null;

  const existing = await idbGetCover(novelId);
  if (existing) {
    // Already safely persisted and readable in IndexedDB — safe to remove legacy copy
    try {
      window.localStorage.removeItem(legacyLocalStorageKey);
    } catch {
      // Ignore removal error
    }
    return existing;
  }

  const blob = dataUrlToBlob(legacyDataUrl);
  const verified = await idbPutCover(novelId, blob);

  // Read-back verification already passed inside idbPutCover — safe to clean legacy localStorage
  try {
    window.localStorage.removeItem(legacyLocalStorageKey);
  } catch {
    // Ignore removal error
  }
  return verified;
}

/**
 * Migrates ALL legacy cover entries matching a prefix so localStorage quota is freed immediately.
 * Never deletes a legacy entry unless IndexedDB copy + read-back verification succeeded.
 */
export async function migrateAllLegacyCovers(prefix: string): Promise<void> {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const keys: string[] = [];
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(prefix)) keys.push(k);
    }
  } catch {
    return;
  }

  for (const key of keys) {
    const novelId = key.slice(prefix.length);
    if (!novelId) continue;
    try {
      await migrateLegacyCoverKey(novelId, key);
    } catch {
      // Keep legacy localStorage data untouched if migration fails
    }
  }
}

/**
 * Safely migrates a legacy localStorage manuscript JSON array into IndexedDB.
 * Only deletes the legacy localStorage entry AFTER verifying the stored data reads back identically.
 */
export async function migrateLegacyManuscriptKey(
  idbKey: string,
  legacyLocalStorageKey: string,
): Promise<NovelBundle[] | null> {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(legacyLocalStorageKey);
  } catch {
    return null;
  }
  if (!raw) return null;

  const existing = await idbGetManuscripts(idbKey);
  if (existing && existing.bundles.length > 0) {
    // Already present and readable in IndexedDB; remove old duplicate safely
    try {
      window.localStorage.removeItem(legacyLocalStorageKey);
    } catch {
      // Ignore removal error
    }
    return existing.bundles;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    // Do NOT delete unparseable legacy data silently; leave untouched
    return null;
  }
  if (!Array.isArray(parsed)) return null;

  const bundles = parsed as NovelBundle[];
  const expectedSummary = summarizeBundles(bundles);

  await idbPutManuscripts(idbKey, bundles);

  // Verify read-back integrity before deleting legacy localStorage data
  const readBack = await idbGetManuscripts(idbKey);
  if (
    !readBack ||
    !Array.isArray(readBack.bundles) ||
    readBack.bundles.length !== bundles.length ||
    summarizeBundles(readBack.bundles) !== expectedSummary
  ) {
    const err = new Error(
      'La migración del manuscrito a IndexedDB no superó la comprobación de lectura.',
    );
    err.name = 'IndexedDBVerificationError';
    throw err;
  }

  try {
    window.localStorage.removeItem(legacyLocalStorageKey);
  } catch {
    // Ignore removal error
  }

  return readBack.bundles;
}
