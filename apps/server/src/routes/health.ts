import { Hono } from 'hono';
import type { VectorStoreAdapter } from '@aurx/core/adapters';
import type { ModelProvider } from '@aurx/core/schema';

type StatsAwareStore = VectorStoreAdapter & {
  getStats?: () => { indexedDocs: number; indexedChunks: number };
};

export function createHealthRoutes(options: {
  vectorStore: StatsAwareStore;
  defaultProvider: () => ModelProvider;
}): Hono {
  const router = new Hono();

  router.get('/health', async (c) => {
    const stats = options.vectorStore.getStats
      ? options.vectorStore.getStats()
      : await (async () => {
          const docs = await options.vectorStore.listDocuments();
          return {
            indexedDocs: docs.length,
            indexedChunks: docs.reduce((sum, d) => sum + d.chunkCount, 0),
          };
        })();
    return c.json(
      {
        ok: true,
        provider: options.defaultProvider(),
        indexedDocs: stats.indexedDocs,
        indexedChunks: stats.indexedChunks,
      },
      200
    );
  });

  return router;
}
