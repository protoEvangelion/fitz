/**
 * Local-only persistence. IndexedDB is the source of truth; localStorage is
 * kept as a mirror so a cleared-IDB browser still boots with the last session.
 * There is no network call anywhere in this app.
 */
const DB_NAME = "fitz";
const STORE = "state";
const KEY = "app";
const LS_KEY = "fitz:state";
const SNAP_KEY = "fitz:snapshot";
const SNAP_DAY = "fitz:snapshotDay";

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === "undefined") return resolve(null);
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
}

export interface LoadResult<T> {
  /** False only when no store could be read at all; never overwrite in that case. */
  ok: boolean;
  value: T | null;
}

export async function loadState<T>(): Promise<LoadResult<T>> {
  const db = await openDb();
  if (db) {
    const fromDb = await new Promise<T | null>((resolve) => {
      const tx = db.transaction(STORE, "readonly");
      const req = tx.objectStore(STORE).get(KEY);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    });
    if (fromDb) return { ok: true, value: fromDb };
  }
  try {
    const raw = localStorage.getItem(LS_KEY);
    return { ok: true, value: raw ? (JSON.parse(raw) as T) : null };
  } catch {
    return { ok: false, value: null };
  }
}

/**
 * One snapshot per calendar day, kept in localStorage. If the database is ever
 * emptied under us (iOS evicting site data, a failed migration), this is what
 * gets the session back.
 */
export function saveSnapshot<T>(state: T, force = false): void {
  try {
    const logs = (state as { logs?: unknown[] }).logs;
    if (!Array.isArray(logs) || logs.length === 0) return;
    const now = Date.now();
    if (!force) {
      const raw = localStorage.getItem(SNAP_KEY);
      if (raw) {
        const at = (JSON.parse(raw) as { at?: number }).at ?? 0;
        if (now - at < 10 * 60 * 1000) return;
      }
    }
    localStorage.setItem(SNAP_KEY, JSON.stringify({ at: now, state }));
    localStorage.setItem(SNAP_DAY, new Date(now).toISOString().slice(0, 10));
  } catch {
    /* no room: the primary copy is the source of truth anyway */
  }
}

export function readSnapshot<T>(): { at: number; state: T } | null {
  try {
    const raw = localStorage.getItem(SNAP_KEY);
    return raw ? (JSON.parse(raw) as { at: number; state: T }) : null;
  } catch {
    return null;
  }
}

export function clearSnapshot(): void {
  try {
    localStorage.removeItem(SNAP_KEY);
    localStorage.removeItem(SNAP_DAY);
  } catch {
    /* ignore */
  }
}

export async function saveState<T>(state: T): Promise<void> {
  const db = await openDb();
  if (db) {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(state, KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  }
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(state));
  } catch {
    /* quota: the IDB copy is enough */
  }
  saveSnapshot(state);
}

export async function wipeState(): Promise<void> {
  const db = await openDb();
  if (db) {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }
  try {
    localStorage.removeItem(LS_KEY);
  } catch {
    /* ignore */
  }
  clearSnapshot();
}
