import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { VectorStoreAdapter } from '@aurx/core/adapters';
import { JsonVectorStoreAdapter } from '../adapters/jsonVectorStore.js';
import { createProviderResolver, type ServerEnvConfig } from '../adapters/llmProviders.js';
import { PdfTextExtractor } from '../adapters/pdfExtractor.js';
import { SqliteHybridStore } from '../adapters/sqliteHybridStore.js';
import { IngestionService } from '../services/ingestionService.js';
import { AURX_CORPUS_VERSION, seedDefaultAurxDocs } from './aurxDocs.js';

/** Summary returned by {@link buildVectorDb} after seeding the vector store. */
export interface BuildVectorDbResult {
  corpusVersion: string;
  driver: 'sqlite' | 'json';
  targetPath: string;
  provider: string;
  seededDocs: number;
  indexedDocs: number;
  indexedChunks: number;
  embeddingDimension: number | null;
}

/**
 * Builds or updates the AURX.AI knowledge base vector store using the active
 * storage driver (`sqlite` or `json`) and embedding provider (`nvidia-nim` when
 * `NVIDIA_API_KEY` is set, or `mock` / configured `AURX_DEFAULT_PROVIDER`).
 */
export async function buildVectorDb(
  env: ServerEnvConfig = process.env
): Promise<BuildVectorDbResult> {
  const driver = env.AURX_STORAGE_DRIVER === 'json' ? 'json' : 'sqlite';
  const resolver = createProviderResolver(env);
  const resolved = resolver();
  const parser = new PdfTextExtractor();

  let vectorStore: VectorStoreAdapter;
  let sqliteStore: SqliteHybridStore | undefined;
  let targetPath: string;

  if (driver === 'json') {
    targetPath = resolve(
      (env as Record<string, string | undefined>).AURX_STORE_PATH ?? './data/aurx-store.json'
    );
    const jsonStore = new JsonVectorStoreAdapter({ filePath: targetPath });
    await jsonStore.load();
    vectorStore = jsonStore;
  } else {
    targetPath = resolve(env.AURX_SQLITE_PATH ?? './data/aurx.db');
    sqliteStore = new SqliteHybridStore({ dbPath: targetPath });
    vectorStore = sqliteStore;
  }

  try {
    const ingestionService = new IngestionService(vectorStore, parser, resolved.embedding);
    const seededDocs = await seedDefaultAurxDocs(vectorStore, ingestionService);
    const embeddingDimension = await ingestionService.probeEmbeddingDimension();
    const docs = await vectorStore.listDocuments();
    const indexedChunks = docs.reduce((sum, d) => sum + d.chunkCount, 0);

    return {
      corpusVersion: AURX_CORPUS_VERSION,
      driver,
      targetPath,
      provider: resolved.provider,
      seededDocs,
      indexedDocs: docs.length,
      indexedChunks,
      embeddingDimension,
    };
  } finally {
    sqliteStore?.close();
  }
}

const isDirectExecution =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isDirectExecution) {
  buildVectorDb()
    .then((result) => {
      console.log(
        `[aurx-seed] Corpus ${result.corpusVersion} ready: driver=${result.driver}, path=${result.targetPath}, provider=${result.provider}, dim=${result.embeddingDimension ?? 'unknown'}, seeded=${result.seededDocs}, docs=${result.indexedDocs}, chunks=${result.indexedChunks}`
      );
    })
    .catch((err) => {
      console.error('[aurx-seed] Failed to build vector DB:', err);
      process.exit(1);
    });
}
