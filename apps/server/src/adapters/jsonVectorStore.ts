import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { RetrievedChunk, VectorStoreAdapter } from '@aurx/core/adapters';
import { hybridRetrieve } from '@aurx/core/rag';
import type { DocumentChunk, IngestedDocument, UserRole } from '@aurx/core/schema';

interface PersistedStorePayload {
  version: 1;
  documents: IngestedDocument[];
  chunks: DocumentChunk[];
}

export interface JsonVectorStoreOptions {
  filePath?: string;
}

/**
 * Zero-Docker file-backed hybrid vector + lexical/BM25 store.
 * Persists documents and embedded chunks atomically to JSON when `filePath` is provided.
 */
export class JsonVectorStoreAdapter implements VectorStoreAdapter {
  private readonly filePath?: string;
  private documents = new Map<string, IngestedDocument>();
  private chunks: DocumentChunk[] = [];
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(options: JsonVectorStoreOptions = {}) {
    this.filePath = options.filePath;
  }

  async load(): Promise<void> {
    if (!this.filePath) return;
    try {
      const raw = await readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedStorePayload>;
      this.documents.clear();
      for (const doc of parsed.documents ?? []) {
        this.documents.set(doc.id, doc);
      }
      this.chunks = Array.isArray(parsed.chunks) ? parsed.chunks : [];
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code;
      if (code === 'ENOENT') {
        return;
      }
      throw err;
    }
  }

  private async persist(): Promise<void> {
    if (!this.filePath) return;
    const filePath = this.filePath;

    const payload: PersistedStorePayload = {
      version: 1,
      documents: Array.from(this.documents.values()),
      chunks: this.chunks,
    };

    this.writeQueue = this.writeQueue.then(async () => {
      await mkdir(dirname(filePath), { recursive: true });
      const tmpPath = `${filePath}.tmp`;
      await writeFile(tmpPath, JSON.stringify(payload), 'utf8');
      await rename(tmpPath, filePath);
    });

    await this.writeQueue;
  }

  async upsertChunks(doc: IngestedDocument, chunks: DocumentChunk[]): Promise<void> {
    this.documents.set(doc.id, doc);
    this.chunks = this.chunks.filter((c) => c.documentId !== doc.id);
    this.chunks.push(...chunks);
    await this.persist();
  }

  async deleteDocument(documentId: string): Promise<boolean> {
    const existed = this.documents.delete(documentId);
    if (!existed) {
      return false;
    }
    this.chunks = this.chunks.filter((c) => c.documentId !== documentId);
    await this.persist();
    return true;
  }

  async listDocuments(): Promise<IngestedDocument[]> {
    return Array.from(this.documents.values()).sort(
      (a, b) => (b.indexedAt ?? 0) - (a.indexedAt ?? 0)
    );
  }

  async query(
    queryText: string,
    queryEmbedding: number[],
    topK: number,
    documentIds?: string[],
    roles: UserRole[] = ['patient']
  ): Promise<RetrievedChunk[]> {
    return hybridRetrieve({
      query: queryText,
      queryEmbedding,
      chunks: this.chunks,
      topK,
      minScore: 0,
      documentIds,
      roles,
    });
  }

  getStats(): { indexedDocs: number; indexedChunks: number } {
    return {
      indexedDocs: this.documents.size,
      indexedChunks: this.chunks.length,
    };
  }

  /**
   * Returns the stored vector dimension for `documentId`'s first embedded chunk,
   * or `null` if no embedding is stored.
   */
  getDocumentEmbeddingDimension(documentId: string): number | null {
    const chunk = this.chunks.find(
      (c) => c.documentId === documentId && Array.isArray(c.embedding) && c.embedding.length > 0
    );
    return chunk?.embedding ? chunk.embedding.length : null;
  }
}
