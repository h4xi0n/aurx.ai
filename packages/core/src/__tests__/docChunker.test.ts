import { describe, expect, it } from 'vitest';
import { chunkEngineeringDoc } from '../rag/docChunker.js';

describe('DocChunker', () => {
  it('parses ADR frontmatter, preserves heading hierarchy, and never splits fenced code or tables', () => {
    const md = [
      '---',
      'title: ADR-012 Hybrid SQLite FTS5 Storage',
      'status: Accepted',
      'date: 2026-12-10',
      'authors: [Alice, Bob]',
      'supersedes: ADR-003',
      '---',
      '# Architecture',
      '## Storage Engine',
      '```sql',
      'CREATE VIRTUAL TABLE chunks_fts USING fts5(content);',
      'SELECT * FROM chunks_fts WHERE chunks_fts MATCH ?;',
      '```',
      '',
      '| Tier | Max Repos | Max Docs |',
      '|---|---|---|',
      '| Developer | 5 | 2500 |',
      '| Team | 25 | 25000 |',
      '',
      'References ADR-002 and /api/v1/sources.',
    ].join('\n');

    const res = chunkEngineeringDoc({
      documentId: 'adr-12',
      title: 'ADR-012',
      filePath: 'docs/adr/012-sqlite.md',
      content: md,
      maxChars: 80,
    });

    expect(res.frontmatter.status).toBe('Accepted');
    expect(res.frontmatter.supersedes).toBe('ADR-003');
    expect(res.frontmatter.authors).toEqual(['Alice', 'Bob']);

    // Fenced code block must remain intact in a single chunk
    const codeChunk = res.chunks.find((c) => c.content.includes('CREATE VIRTUAL TABLE'));
    expect(codeChunk).toBeDefined();
    expect(codeChunk!.content).toContain('SELECT * FROM chunks_fts');
    expect(codeChunk!.location).toBe('Architecture > Storage Engine');

    // Table must remain intact in a single chunk
    const tableChunk = res.chunks.find((c) => c.content.includes('| Tier | Max Repos |'));
    expect(tableChunk).toBeDefined();
    expect(tableChunk!.content).toContain('| Team | 25 | 25000 |');

    expect(res.edges.some((e) => e.edgeType === 'supersedes' && e.toTarget === 'ADR-003')).toBe(true);
    expect(res.edges.some((e) => e.edgeType === 'documents' && e.toTarget === '/api/v1/sources')).toBe(true);
  });
});
