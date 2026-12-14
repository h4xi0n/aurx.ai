import { describe, expect, it } from 'vitest';
import { chunkCode } from '../rag/codeChunker.js';

describe('CodeChunker', () => {
  it('splits TypeScript at function, class, interface, and route boundaries with metadata and edges', () => {
    const tsCode = [
      "import { Hono } from 'hono';",
      "import { RagAgentService } from '../services/ragAgentService.js';",
      '',
      'export interface AuthContext {',
      '  orgId: string;',
      '  role: string;',
      '}',
      '',
      'export function verifyToken(token: string): boolean {',
      '  return token.startsWith("aurx_live_");',
      '}',
      '',
      "app.post('/api/v1/chat/stream', async (c) => {",
      "  return c.text('ok');",
      '});',
    ].join('\n');

    const res = chunkCode({
      documentId: 'doc-ts-1',
      title: 'routes/chat.ts',
      filePath: 'apps/server/src/routes/chat.ts',
      content: tsCode,
      organizationId: 'org-1',
      projectId: 'proj-1',
      sourceId: 'src-1',
    });

    expect(res.language).toBe('typescript');
    expect(res.imports).toContain('hono');
    expect(res.imports).toContain('../services/ragAgentService.js');
    expect(res.exports).toContain('AuthContext');
    expect(res.exports).toContain('verifyToken');

    const symbols = res.chunks.map((c) => c.symbolName);
    expect(symbols).toContain('AuthContext');
    expect(symbols).toContain('verifyToken');
    expect(symbols).toContain('POST /api/v1/chat/stream');

    const fnChunk = res.chunks.find((c) => c.symbolName === 'verifyToken')!;
    expect(fnChunk.symbolKind).toBe('function');
    expect(fnChunk.startLine).toBe(9);
    expect(fnChunk.endLine).toBe(11);
    expect(fnChunk.organizationId).toBe('org-1');

    expect(res.edges.some((e) => e.edgeType === 'imports' && e.toTarget === 'hono')).toBe(true);
    expect(res.edges.some((e) => e.edgeType === 'calls_endpoint' && e.toTarget === '/api/v1/chat/stream')).toBe(true);
  });

  it('splits Python, Go, Java, Rust, and oversized classes with class header context', () => {
    const py = 'def sync_repo(repo_id):\n  return repo_id\n\nclass SyncWorker:\n  def run(self):\n    pass';
    expect(chunkCode({ documentId: 'py1', title: 'sync.py', filePath: 'sync.py', content: py }).chunks.map((c) => c.symbolName)).toContain('sync_repo');

    const go = 'package main\nfunc HandleHealth() string {\n  return "ok"\n}';
    expect(chunkCode({ documentId: 'go1', title: 'main.go', filePath: 'main.go', content: go }).chunks.map((c) => c.symbolName)).toContain('HandleHealth');

    const java = 'public class BillingService {\n  public void charge() {}\n}';
    expect(chunkCode({ documentId: 'jv1', title: 'BillingService.java', filePath: 'BillingService.java', content: java }).chunks.map((c) => c.symbolName)).toContain('BillingService');

    const rs = 'pub fn verify_hmac(sig: &str) -> bool {\n  true\n}';
    expect(chunkCode({ documentId: 'rs1', title: 'auth.rs', filePath: 'auth.rs', content: rs }).chunks.map((c) => c.symbolName)).toContain('verify_hmac');

    const bigClass = [
      'export class BigService {',
      `  alphaMethod() {\n    return "${'a'.repeat(180)}";\n  }`,
      `  betaMethod() {\n    return "${'b'.repeat(180)}";\n  }`,
      '}',
    ].join('\n');
    const splitRes = chunkCode({
      documentId: 'big-1',
      title: 'BigService.ts',
      filePath: 'BigService.ts',
      content: bigClass,
      maxChars: 220,
    });
    expect(splitRes.chunks.length).toBeGreaterThan(1);
    expect(splitRes.chunks.some((c) => c.content.includes('// Class context: export class BigService {'))).toBe(true);

    const unknown = chunkCode({
      documentId: 'unk-1',
      title: 'Dockerfile',
      filePath: 'Dockerfile',
      content: 'FROM node:22-alpine\nWORKDIR /app\n',
    });
    expect(unknown.language).toBe('text');
    expect(unknown.chunks.length).toBe(1);
  });
});
