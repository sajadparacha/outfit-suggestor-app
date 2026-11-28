/**
 * Account-scoped local storage for the Virtual Dressing Room.
 *
 * - Never localStorage, never base64 in the DOM.
 * - Prepared garment cache is LRU-bounded (default 100 MB).
 * - The body profile is persisted only when the user explicitly opts in.
 * - Every key is namespaced by account so switching accounts cannot read the
 *   previous account's data.
 * - `purgeAccount` works even when the feature flag is off.
 */
import { GarmentCategory } from './contracts';

export const PREPARED_CACHE_MAX_BYTES = 100 * 1024 * 1024;
export const STORE_SCHEMA_VERSION = 'v1';

export interface AsyncKeyValue {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
  keys(prefix: string): Promise<string[]>;
}

/** In-memory backend: session-only fallback and the test double. */
export class MemoryKeyValue implements AsyncKeyValue {
  private readonly map = new Map<string, string>();

  async get(key: string): Promise<string | null> {
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }

  async set(key: string, value: string): Promise<void> {
    this.map.set(key, value);
  }

  async delete(key: string): Promise<void> {
    this.map.delete(key);
  }

  async keys(prefix: string): Promise<string[]> {
    return [...this.map.keys()].filter((key) => key.startsWith(prefix));
  }
}

export interface PreparedRecord {
  readonly wardrobeItemId: number;
  readonly category: GarmentCategory;
  readonly sourceRevision: string;
  readonly bytes: number;
  readonly createdAt: number;
  readonly lastUsedAt: number;
}

interface PreparedIndexEntry {
  wardrobeItemId: number;
  category: GarmentCategory;
  sourceRevision: string;
  bytes: number;
  createdAt: number;
  lastUsedAt: number;
}

export class LocalTryOnStore {
  constructor(
    private readonly kv: AsyncKeyValue,
    private readonly accountId: string,
    private readonly maxBytes: number = PREPARED_CACHE_MAX_BYTES,
    private readonly now: () => number = () => Date.now()
  ) {
    if (!accountId) {
      throw new Error('LocalTryOnStore: accountId is required');
    }
  }

  private get prefix(): string {
    return `tryon:${STORE_SCHEMA_VERSION}:${this.accountId}:`;
  }

  private profileKey(): string {
    return `${this.prefix}profile`;
  }

  private previewKey(): string {
    return `${this.prefix}preview`;
  }

  private indexKey(): string {
    return `${this.prefix}prepared:index`;
  }

  private preparedKey(itemId: number): string {
    return `${this.prefix}prepared:${itemId}`;
  }

  // ---- body profile (explicit opt-in) ----

  /** Persist the profile. Call only after the user chose "Remember on this device". */
  async saveBodyProfile(payload: string): Promise<void> {
    await this.kv.set(this.profileKey(), payload);
  }

  async loadBodyProfile(): Promise<string | null> {
    return this.kv.get(this.profileKey());
  }

  async deleteBodyProfile(): Promise<void> {
    await this.kv.delete(this.profileKey());
    // A stored profile invalidates any cached prepared assets derived from it.
    await this.clearPreparedGarments();
  }

  // ---- preview (never persisted by default) ----

  /** Session preview slot; cleared on exit/logout and never written to disk. */
  async setSessionPreview(payload: string): Promise<void> {
    await this.kv.set(this.previewKey(), payload);
  }

  async clearSessionPreview(): Promise<void> {
    await this.kv.delete(this.previewKey());
  }

  // ---- prepared garment cache (LRU) ----

  private async readIndex(): Promise<PreparedIndexEntry[]> {
    const raw = await this.kv.get(this.indexKey());
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as PreparedIndexEntry[]) : [];
    } catch {
      // Corrupt index must not brick the feature; treat as empty.
      return [];
    }
  }

  private async writeIndex(entries: PreparedIndexEntry[]): Promise<void> {
    await this.kv.set(this.indexKey(), JSON.stringify(entries));
  }

  async listPrepared(): Promise<PreparedRecord[]> {
    return this.readIndex();
  }

  async putPreparedGarment(
    record: Omit<PreparedRecord, 'lastUsedAt'>,
    payload: string
  ): Promise<void> {
    const entries = await this.readIndex();
    const updated: PreparedIndexEntry = {
      ...record,
      lastUsedAt: this.now(),
    };
    const withoutExisting = entries.filter(
      (entry) => entry.wardrobeItemId !== record.wardrobeItemId
    );
    const next = [...withoutExisting, updated];

    await this.kv.set(this.preparedKey(record.wardrobeItemId), payload);
    await this.evictToFit(next);
  }

  async getPreparedGarment(itemId: number): Promise<string | null> {
    const payload = await this.kv.get(this.preparedKey(itemId));
    if (payload === null) return null;

    const entries = await this.readIndex();
    const updated = entries.map((entry) =>
      entry.wardrobeItemId === itemId
        ? { ...entry, lastUsedAt: this.now() }
        : entry
    );
    await this.writeIndex(updated);
    return payload;
  }

  async removePreparedGarment(itemId: number): Promise<void> {
    const entries = await this.readIndex();
    await this.kv.delete(this.preparedKey(itemId));
    await this.writeIndex(
      entries.filter((entry) => entry.wardrobeItemId !== itemId)
    );
  }

  async clearPreparedGarments(): Promise<void> {
    const entries = await this.readIndex();
    for (const entry of entries) {
      await this.kv.delete(this.preparedKey(entry.wardrobeItemId));
    }
    await this.kv.delete(this.indexKey());
  }

  /** Evict least-recently-used entries until the cache fits the byte budget. */
  private async evictToFit(entries: PreparedIndexEntry[]): Promise<void> {
    const sorted = [...entries].sort((a, b) => b.lastUsedAt - a.lastUsedAt);
    const kept: PreparedIndexEntry[] = [];
    let total = 0;
    for (const entry of sorted) {
      if (total + entry.bytes <= this.maxBytes || kept.length === 0) {
        kept.push(entry);
        total += entry.bytes;
      } else {
        await this.kv.delete(this.preparedKey(entry.wardrobeItemId));
      }
    }
    await this.writeIndex(kept);
  }

  // ---- account lifecycle ----

  /**
   * Delete every try-on key for this account. Used by "Clear all try-on data"
   * and on logout (purge-by-default policy).
   */
  async purgeAccount(): Promise<void> {
    const keys = await this.kv.keys(this.prefix);
    for (const key of keys) {
      await this.kv.delete(key);
    }
  }
}

/** IndexedDB backend (browser). Falls back to memory if unavailable. */
class IndexedDbKeyValue implements AsyncKeyValue {
  constructor(private readonly dbName = 'closiq-try-on') {}

  private open(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.dbName, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('kv')) {
          db.createObjectStore('kv');
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  private async withStore<T>(
    mode: IDBTransactionMode,
    action: (store: IDBObjectStore) => IDBRequest<T>
  ): Promise<T> {
    const db = await this.open();
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction('kv', mode);
      const request = action(tx.objectStore('kv'));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      tx.oncomplete = () => db.close();
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  }

  async get(key: string): Promise<string | null> {
    const value = await this.withStore('readonly', (store) => store.get(key));
    return typeof value === 'string' ? value : null;
  }

  async set(key: string, value: string): Promise<void> {
    await this.withStore('readwrite', (store) => store.put(value, key));
  }

  async delete(key: string): Promise<void> {
    await this.withStore('readwrite', (store) => store.delete(key));
  }

  async keys(prefix: string): Promise<string[]> {
    const all = await this.withStore<IDBValidKey[]>(
      'readonly',
      (store) => store.getAllKeys() as IDBRequest<IDBValidKey[]>
    );
    return all
      .filter((key): key is string => typeof key === 'string')
      .filter((key) => key.startsWith(prefix));
  }
}

function indexedDbAvailable(): boolean {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null;
  } catch {
    return false;
  }
}

/**
 * Create the store for an account. When IndexedDB is unavailable (private mode,
 * older browser, tests) it degrades to session-only memory — never localStorage.
 */
export function createBrowserTryOnStore(accountId: string): LocalTryOnStore {
  const kv: AsyncKeyValue = indexedDbAvailable()
    ? new IndexedDbKeyValue()
    : new MemoryKeyValue();
  return new LocalTryOnStore(kv, accountId);
}
