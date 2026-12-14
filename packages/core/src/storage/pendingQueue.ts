import type { PendingPrompt } from '../schema/entities.js';
import {
  MemoryKeyValueBackend,
  PENDING_QUEUE_STORE_NAME,
  resolveStorageBackend,
  type KeyValueStoreBackend,
  type StorageResolutionOptions,
} from './sessionStore.js';

/**
 * Persistent offline prompt queue backed by IndexedDB (`aurx-db`), with automatic
 * fallback to `localStorage` and in-memory storage.
 */
export class PendingQueue {
  private backend: KeyValueStoreBackend<PendingPrompt>;
  private readonly fallbackMemory = new MemoryKeyValueBackend<PendingPrompt>();
  private readonly options?: StorageResolutionOptions;

  constructor(
    backendOrOptions?: KeyValueStoreBackend<PendingPrompt> | StorageResolutionOptions
  ) {
    if (backendOrOptions && 'getAll' in backendOrOptions) {
      this.backend = backendOrOptions;
    } else {
      this.options = backendOrOptions;
      this.backend = resolveStorageBackend<PendingPrompt>(
        PENDING_QUEUE_STORE_NAME,
        'aurx:pendingQueue',
        backendOrOptions
      );
    }
  }

  get backendKind(): KeyValueStoreBackend<PendingPrompt>['kind'] {
    return this.backend.kind;
  }

  private async withFallback<R>(
    op: (backend: KeyValueStoreBackend<PendingPrompt>) => Promise<R>
  ): Promise<R> {
    try {
      return await op(this.backend);
    } catch {
      if (this.backend.kind === 'indexeddb') {
        this.backend = resolveStorageBackend<PendingPrompt>(
          PENDING_QUEUE_STORE_NAME,
          'aurx:pendingQueue',
          { indexedDB: null, localStorage: this.options?.localStorage }
        );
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

  async enqueue(item: PendingPrompt): Promise<void> {
    await this.withFallback((b) => b.put(item));
  }

  async listPending(): Promise<PendingPrompt[]> {
    const items = await this.withFallback((b) => b.getAll());
    return items.sort((a, b) => a.createdAt - b.createdAt);
  }

  async remove(id: string): Promise<void> {
    await this.withFallback((b) => b.delete(id));
  }
}
