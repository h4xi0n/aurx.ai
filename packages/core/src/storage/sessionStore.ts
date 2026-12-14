import type { ChatSession } from '../schema/entities.js';

export const AURX_DB_NAME = 'aurx-db';
export const AURX_DB_VERSION = 1;
export const SESSIONS_STORE_NAME = 'sessions';
export const PENDING_QUEUE_STORE_NAME = 'pendingQueue';

export interface KeyValueStoreBackend<T extends { id: string }> {
  readonly kind: 'indexeddb' | 'localstorage' | 'memory';
  getAll(): Promise<T[]>;
  get(id: string): Promise<T | null>;
  put(item: T): Promise<void>;
  delete(id: string): Promise<void>;
}

export class MemoryKeyValueBackend<T extends { id: string }>
  implements KeyValueStoreBackend<T>
{
  readonly kind = 'memory' as const;
  private readonly store = new Map<string, T>();

  async getAll(): Promise<T[]> {
    return Array.from(this.store.values()).map((item) => structuredClone(item));
  }

  async get(id: string): Promise<T | null> {
    const item = this.store.get(id);
    return item ? structuredClone(item) : null;
  }

  async put(item: T): Promise<void> {
    this.store.set(item.id, structuredClone(item));
  }

  async delete(id: string): Promise<void> {
    this.store.delete(id);
  }
}

export class LocalStorageKeyValueBackend<T extends { id: string }>
  implements KeyValueStoreBackend<T>
{
  readonly kind = 'localstorage' as const;

  constructor(
    private readonly storage: Storage,
    private readonly storageKey: string
  ) {}

  private readMap(): Record<string, T> {
    const raw = this.storage.getItem(this.storageKey);
    if (!raw) return {};
    try {
      const parsed = JSON.parse(raw) as Record<string, T>;
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  private writeMap(map: Record<string, T>): void {
    this.storage.setItem(this.storageKey, JSON.stringify(map));
  }

  async getAll(): Promise<T[]> {
    return Object.values(this.readMap());
  }

  async get(id: string): Promise<T | null> {
    const map = this.readMap();
    return map[id] ?? null;
  }

  async put(item: T): Promise<void> {
    const map = this.readMap();
    map[item.id] = item;
    this.writeMap(map);
  }

  async delete(id: string): Promise<void> {
    const map = this.readMap();
    delete map[id];
    this.writeMap(map);
  }
}

export class IndexedDBKeyValueBackend<T extends { id: string }>
  implements KeyValueStoreBackend<T>
{
  readonly kind = 'indexeddb' as const;
  private dbPromise: Promise<IDBDatabase> | null = null;

  constructor(
    private readonly idbFactory: IDBFactory,
    private readonly storeName: string
  ) {}

  private openDb(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = this.idbFactory.open(AURX_DB_NAME, AURX_DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(SESSIONS_STORE_NAME)) {
          db.createObjectStore(SESSIONS_STORE_NAME, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(PENDING_QUEUE_STORE_NAME)) {
          db.createObjectStore(PENDING_QUEUE_STORE_NAME, { keyPath: 'id' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
    });
    return this.dbPromise;
  }

  async getAll(): Promise<T[]> {
    const db = await this.openDb();
    return new Promise<T[]>((resolve, reject) => {
      const tx = db.transaction(this.storeName, 'readonly');
      const store = tx.objectStore(this.storeName);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as T[]) ?? []);
      req.onerror = () => reject(req.error ?? new Error('IndexedDB getAll failed'));
    });
  }

  async get(id: string): Promise<T | null> {
    const db = await this.openDb();
    return new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(this.storeName, 'readonly');
      const store = tx.objectStore(this.storeName);
      const req = store.get(id);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error('IndexedDB get failed'));
    });
  }

  async put(item: T): Promise<void> {
    const db = await this.openDb();
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction(this.storeName, 'readwrite');
      const store = tx.objectStore(this.storeName);
      const req = store.put(item);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error ?? new Error('IndexedDB put failed'));
    });
  }

  async delete(id: string): Promise<void> {
    const db = await this.openDb();
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction(this.storeName, 'readwrite');
      const store = tx.objectStore(this.storeName);
      const req = store.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error ?? new Error('IndexedDB delete failed'));
    });
  }
}

export interface StorageResolutionOptions {
  indexedDB?: IDBFactory | null;
  localStorage?: Storage | null;
}

export function resolveStorageBackend<T extends { id: string }>(
  storeName: string,
  localStorageKey: string,
  options?: StorageResolutionOptions
): KeyValueStoreBackend<T> {
  const idb =
    options?.indexedDB !== undefined
      ? options.indexedDB
      : typeof globalThis !== 'undefined' && 'indexedDB' in globalThis
        ? globalThis.indexedDB
        : null;

  if (idb) {
    return new IndexedDBKeyValueBackend<T>(idb, storeName);
  }

  const ls =
    options?.localStorage !== undefined
      ? options.localStorage
      : typeof globalThis !== 'undefined' && 'localStorage' in globalThis
        ? globalThis.localStorage
        : null;

  if (ls) {
    try {
      const probeKey = `${localStorageKey}:__probe__`;
      ls.setItem(probeKey, '1');
      ls.removeItem(probeKey);
      return new LocalStorageKeyValueBackend<T>(ls, localStorageKey);
    } catch {
      // Fall through to MemoryKeyValueBackend
    }
  }

  return new MemoryKeyValueBackend<T>();
}

/**
 * Persistent chat session store backed by IndexedDB (`aurx-db`), with automatic
 * fallback to `localStorage` and in-memory storage for SSR/private mode/tests.
 */
export class SessionStore {
  private backend: KeyValueStoreBackend<ChatSession>;
  private readonly fallbackMemory = new MemoryKeyValueBackend<ChatSession>();
  private readonly options?: StorageResolutionOptions;

  constructor(
    backendOrOptions?: KeyValueStoreBackend<ChatSession> | StorageResolutionOptions
  ) {
    if (backendOrOptions && 'getAll' in backendOrOptions) {
      this.backend = backendOrOptions;
    } else {
      this.options = backendOrOptions;
      this.backend = resolveStorageBackend<ChatSession>(
        SESSIONS_STORE_NAME,
        'aurx:sessions',
        backendOrOptions
      );
    }
  }

  get backendKind(): KeyValueStoreBackend<ChatSession>['kind'] {
    return this.backend.kind;
  }

  private async withFallback<R>(
    op: (backend: KeyValueStoreBackend<ChatSession>) => Promise<R>
  ): Promise<R> {
    try {
      return await op(this.backend);
    } catch {
      if (this.backend.kind === 'indexeddb') {
        const lsBackend = resolveStorageBackend<ChatSession>(
          SESSIONS_STORE_NAME,
          'aurx:sessions',
          { indexedDB: null, localStorage: this.options?.localStorage }
        );
        this.backend = lsBackend;
        try {
          return await op(this.backend);
        } catch {
          this.backend = this.fallbackMemory;
          return op(this.backend);
        }
      }
      this.backend = this.fallbackMemory;
      return op(this.backend);
    }
  }

  async listSessions(): Promise<ChatSession[]> {
    const sessions = await this.withFallback((b) => b.getAll());
    return sessions.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async getSession(id: string): Promise<ChatSession | null> {
    return this.withFallback((b) => b.get(id));
  }

  async saveSession(session: ChatSession): Promise<void> {
    await this.withFallback((b) => b.put(session));
  }

  async deleteSession(id: string): Promise<void> {
    await this.withFallback((b) => b.delete(id));
  }
}
