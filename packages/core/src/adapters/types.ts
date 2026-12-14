import type { DocumentChunk, IngestedDocument, UserRole } from '../schema/entities.js';
import type { HistoryTurn } from '../schema/api.js';

export interface RetrievedChunk extends DocumentChunk {
  score: number;
  denseScore?: number;
  lexicalScore?: number;
}

export interface VectorStoreAdapter {
  upsertChunks(doc: IngestedDocument, chunks: DocumentChunk[]): Promise<void>;
  deleteDocument(documentId: string): Promise<boolean>;
  listDocuments(): Promise<IngestedDocument[]>;
  query(
    queryText: string,
    queryEmbedding: number[],
    topK: number,
    documentIds?: string[],
    roles?: UserRole[]
  ): Promise<RetrievedChunk[]>;
}

export interface EmbeddingAdapter {
  embed(texts: string[]): Promise<number[][]>;
}

export interface LLMProviderAdapter {
  streamChat(params: {
    systemPrompt: string;
    messages: HistoryTurn[];
    signal?: AbortSignal;
  }): AsyncIterable<string>;
}

export interface DocumentParserAdapter {
  parse(filename: string, data: Uint8Array | string): Promise<string>;
}

export * from './connectors.js';
export * from './platformStorage.js';
export * from './reranker.js';
