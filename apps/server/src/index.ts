import { resolve } from 'node:path';
import { serve } from '@hono/node-server';
import { JsonVectorStoreAdapter } from './adapters/jsonVectorStore.js';
import { SqliteHybridStore } from './adapters/sqliteHybridStore.js';
import { createApp } from './app.js';
import { seedDefaultAurxDocs } from './seed/aurxDocs.js';

async function main() {
  const port = Number.parseInt(process.env.PORT ?? '8787', 10);
  const driver = process.env.AURX_STORAGE_DRIVER ?? 'sqlite';

  let vectorStore;
  let platformStorage;

  if (driver === 'json') {
    const storePath = resolve(process.env.AURX_STORE_PATH ?? './data/aurx-store.json');
    const jsonStore = new JsonVectorStoreAdapter({ filePath: storePath });
    await jsonStore.load();
    vectorStore = jsonStore;
  } else {
    const dbPath = resolve(process.env.AURX_SQLITE_PATH ?? './data/aurx.db');
    const sqliteStore = new SqliteHybridStore({ dbPath });
    vectorStore = sqliteStore;
    platformStorage = sqliteStore;
  }

  const { app, ingestionService, syncOrchestrator } = createApp({
    vectorStore,
    platformStorage,
  });
  const seededCount = await seedDefaultAurxDocs(vectorStore, ingestionService);
  if (seededCount > 0) {
    console.log(`[aurx-server] Seeded ${seededCount} default Aurx documentation files.`);
  }

  syncOrchestrator.startWorker(5000);

  serve(
    {
      fetch: app.fetch,
      port,
    },
    (info) => {
      console.log(`[aurx-server] Listening on http://127.0.0.1:${info.port} (storage=${driver})`);
    }
  );
}

main().catch((err) => {
  console.error('[aurx-server] Fatal startup error:', err);
  process.exit(1);
});
