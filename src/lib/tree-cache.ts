import type { WireTree } from '@/lib/tree-wire';

/**
 * The last tree loaded in this browser (IndexedDB), with its ETag, so the page only asks whether
 * it changed. One tree is kept: loading another account's replaces it, and signing out removes it.
 * Storage that is unavailable is skipped.
 */

export interface CachedTree {
  /** Names the store's version and the user it was loaded for (see /api/tree) */
  etag: string;
  tree: WireTree;
}

/** Whether a tree was loaded signed out, so it holds no private persons */
export const isAnonymousTree = (cached: CachedTree) => cached.etag.endsWith('-anon"');

const DB_NAME = 'family-tree';
const STORE = 'tree';
const KEY = 'last';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  try {
    const db = await open();
    try {
      return await new Promise<T>((resolve, reject) => {
        const request = action(db.transaction(STORE, mode).objectStore(STORE));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function readCachedTree(): Promise<CachedTree | null> {
  return (await run<CachedTree | undefined>('readonly', (store) => store.get(KEY))) ?? null;
}

export async function writeCachedTree(cached: CachedTree): Promise<void> {
  await run('readwrite', (store) => store.put(cached, KEY));
}

export async function clearCachedTree(): Promise<void> {
  await run('readwrite', (store) => store.delete(KEY));
}
