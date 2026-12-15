import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildVectorDb } from '../seed/buildVectorDb.js';

describe('buildVectorDb CLI (seed:kb) (SITE-01 #5)', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('seeds SQLite vector DB idempotently with mock embeddings', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'aurx-seed-sqlite-'));
    tempDirs.push(dir);
    const dbPath = join(dir, 'aurx.db');

    const first = await buildVectorDb({
      AURX_STORAGE_DRIVER: 'sqlite',
      AURX_SQLITE_PATH: dbPath,
      AURX_DEFAULT_PROVIDER: 'mock',
    });

    expect(first.driver).toBe('sqlite');
    expect(first.provider).toBe('mock');
    expect(first.seededDocs).toBe(9);
    expect(first.indexedDocs).toBe(9);
    expect(first.indexedChunks).toBeGreaterThan(9);
    expect(first.embeddingDimension).toBe(256);

    const second = await buildVectorDb({
      AURX_STORAGE_DRIVER: 'sqlite',
      AURX_SQLITE_PATH: dbPath,
      AURX_DEFAULT_PROVIDER: 'mock',
    });
    expect(second.seededDocs).toBe(0);
    expect(second.indexedDocs).toBe(9);
  });

  it('seeds JSON vector store cleanly when AURX_STORAGE_DRIVER=json', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'aurx-seed-json-'));
    tempDirs.push(dir);
    const storePath = join(dir, 'aurx-store.json');

    const result = await buildVectorDb({
      AURX_STORAGE_DRIVER: 'json',
      AURX_STORE_PATH: storePath,
      AURX_DEFAULT_PROVIDER: 'mock',
    } as Record<string, string>);

    expect(result.driver).toBe('json');
    expect(result.seededDocs).toBe(9);
    expect(result.indexedDocs).toBe(9);
    expect(result.indexedChunks).toBeGreaterThan(9);
    expect(result.embeddingDimension).toBe(256);
  });
});
