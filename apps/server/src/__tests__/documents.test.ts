import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MAX_UPLOAD_SIZE_BYTES } from '@aurx/core/schema';
import { JsonVectorStoreAdapter } from '../adapters/jsonVectorStore.js';
import { createApp } from '../app.js';

/**
 * Builds a minimal valid PDF 1.4 buffer with optional text content.
 * When `text` is empty, produces a valid PDF page with no text operators (scanned/image-only simulation).
 */
function buildMinimalPdf(text: string): Uint8Array {
  const escaped = text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const streamBody = text
    ? `BT\n/F1 12 Tf\n72 720 Td\n(${escaped}) Tj\nET`
    : '';

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamBody, 'utf8')} >>\nstream\n${streamBody}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }

  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return new Uint8Array(Buffer.from(pdf, 'utf8'));
}

describe('GET /api/v1/health & /api/v1/documents (#9)', () => {
  it('returns health status and supports .md, .txt, .json, and text .pdf ingestion + persistence + delete', async () => {
    const tempDir = await mkdtemp(join(tmpDirRoot(), 'aurx-test-'));
    const storePath = join(tempDir, 'store.json');

    try {
      const vectorStore = new JsonVectorStoreAdapter({ filePath: storePath });
      const { app } = createApp({ vectorStore, env: { mockChunkDelayMs: 0 } });

      const healthRes = await app.request('/api/v1/health');
      expect(healthRes.status).toBe(200);
      expect(await healthRes.json()).toEqual({
        ok: true,
        provider: 'mock',
        indexedDocs: 0,
        indexedChunks: 0,
      });

      // 1. JSON upload (.md)
      const mdRes = await app.request('/api/v1/documents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: 'guide.md',
          content: '# Guide\n\nAurx indexes Markdown documents cleanly.',
        }),
      });
      expect(mdRes.status).toBe(201);
      const mdJson = (await mdRes.json()) as { document: { id: string; ext: string; chunkCount: number } };
      expect(mdJson.document.ext).toBe('.md');
      expect(mdJson.document.chunkCount).toBeGreaterThan(0);

      // 2. Multipart upload (.txt)
      const txtForm = new FormData();
      txtForm.append('file', new File(['Plain text knowledge base entry.'], 'notes.txt', { type: 'text/plain' }));
      const txtRes = await app.request('/api/v1/documents', {
        method: 'POST',
        body: txtForm,
      });
      expect(txtRes.status).toBe(201);

      // 3. JSON file upload (.json)
      const jsonForm = new FormData();
      jsonForm.append(
        'file',
        new File([JSON.stringify({ service: 'aurx', retries: 3 })], 'config.json', {
          type: 'application/json',
        })
      );
      const jsonRes = await app.request('/api/v1/documents', {
        method: 'POST',
        body: jsonForm,
      });
      expect(jsonRes.status).toBe(201);

      // 4. Text PDF upload (.pdf)
      const pdfBytes = buildMinimalPdf('Aurx PDF extraction works cleanly.');
      const pdfForm = new FormData();
      pdfForm.append('file', new File([pdfBytes], 'manual.pdf', { type: 'application/pdf' }));
      const pdfRes = await app.request('/api/v1/documents', {
        method: 'POST',
        body: pdfForm,
      });
      expect(pdfRes.status).toBe(201);
      const pdfJson = (await pdfRes.json()) as { document: { ext: string; chunkCount: number } };
      expect(pdfJson.document.ext).toBe('.pdf');
      expect(pdfJson.document.chunkCount).toBeGreaterThan(0);

      // List documents
      const listRes = await app.request('/api/v1/documents');
      expect(listRes.status).toBe(200);
      const listJson = (await listRes.json()) as { documents: Array<{ id: string }> };
      expect(listJson.documents).toHaveLength(4);

      // Verify file-backed persistence across new JsonVectorStoreAdapter instance
      const reloadedStore = new JsonVectorStoreAdapter({ filePath: storePath });
      await reloadedStore.load();
      expect(await reloadedStore.listDocuments()).toHaveLength(4);

      // Delete existing document -> 200
      const delRes = await app.request(`/api/v1/documents/${mdJson.document.id}`, {
        method: 'DELETE',
      });
      expect(delRes.status).toBe(200);
      expect(await delRes.json()).toEqual({ deleted: true });

      // Delete missing document -> 404
      const missingDel = await app.request('/api/v1/documents/non-existent-id', {
        method: 'DELETE',
      });
      expect(missingDel.status).toBe(404);
      const missingJson = (await missingDel.json()) as { code: string };
      expect(missingJson.code).toBe('NOT_FOUND');
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it('rejects .exe (400), oversize files (413 FILE_TOO_LARGE), and scanned/empty PDFs (400 EMPTY_PDF_TEXT)', async () => {
    const { app } = createApp({ env: { mockChunkDelayMs: 0 } });

    // .exe rejection
    const exeForm = new FormData();
    exeForm.append('file', new File(['MZ...'], 'malware.exe', { type: 'application/octet-stream' }));
    const exeRes = await app.request('/api/v1/documents', {
      method: 'POST',
      body: exeForm,
    });
    expect(exeRes.status).toBe(400);
    const exeJson = (await exeRes.json()) as { code: string };
    expect(exeJson.code).toBe('UNSUPPORTED_FILE_TYPE');

    // Oversize rejection (> 5 MB)
    const oversizedContent = 'a'.repeat(MAX_UPLOAD_SIZE_BYTES + 1);
    const bigRes = await app.request('/api/v1/documents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: 'huge.txt', content: oversizedContent }),
    });
    expect(bigRes.status).toBe(413);
    const bigJson = (await bigRes.json()) as { code: string };
    expect(bigJson.code).toBe('FILE_TOO_LARGE');

    // Scanned / empty PDF rejection
    const emptyPdfBytes = buildMinimalPdf('');
    const emptyPdfForm = new FormData();
    emptyPdfForm.append('file', new File([emptyPdfBytes], 'scanned.pdf', { type: 'application/pdf' }));
    const emptyPdfRes = await app.request('/api/v1/documents', {
      method: 'POST',
      body: emptyPdfForm,
    });
    expect(emptyPdfRes.status).toBe(400);
    const emptyPdfJson = (await emptyPdfRes.json()) as { code: string };
    expect(emptyPdfJson.code).toBe('EMPTY_PDF_TEXT');
  });
});

function tmpDirRoot(): string {
  return tmpdir();
}
