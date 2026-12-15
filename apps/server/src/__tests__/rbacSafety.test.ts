import { describe, expect, it, vi } from 'vitest';
import type { EmbeddingAdapter, LLMProviderAdapter } from '@aurx/core/adapters';
import { MockEmbeddingAdapter, MockLLMProvider } from '@aurx/core/rag';
import { createApp } from '../app.js';
import { seedDefaultAurxDocs } from '../seed/aurxDocs.js';

interface ParsedSSEFrame {
  event: string;
  data: Record<string, unknown>;
}

async function readSSEFrames(res: Response): Promise<ParsedSSEFrame[]> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let raw = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    raw += decoder.decode(value, { stream: true });
  }

  const frames: ParsedSSEFrame[] = [];
  for (const block of raw.split(/\r?\n\r?\n/)) {
    const trimmed = block.trim();
    if (!trimmed) continue;
    let event = 'message';
    const dataLines: string[] = [];
    for (const line of trimmed.split(/\r?\n/)) {
      if (line.startsWith('event:')) {
        event = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length > 0) {
      frames.push({
        event,
        data: JSON.parse(dataLines.join('\n')) as Record<string, unknown>,
      });
    }
  }

  return frames;
}

describe('RBAC & Healthcare Safety Gates', () => {
  const STAFF_TOKEN = 'staff-secret-token-123';
  const ADMIN_TOKEN = 'admin-secret-token-456';

  it('enforces RBAC on GET, POST, and DELETE /api/v1/documents and never trusts unverified tokens', async () => {
    const { app, vectorStore, ingestionService } = createApp({
      env: {
        AURX_STAFF_TOKEN: STAFF_TOKEN,
        AURX_ADMIN_TOKEN: ADMIN_TOKEN,
        mockChunkDelayMs: 0,
      },
    });
    await seedDefaultAurxDocs(vectorStore, ingestionService);

    // 1. Unauthenticated (patient) only sees public docs, not aurx-internal-ops-runbook
    const patientListRes = await app.request('/api/v1/documents');
    expect(patientListRes.status).toBe(200);
    const patientDocs = (await patientListRes.json()) as {
      documents: Array<{ id: string; visibility?: string }>;
    };
    expect(patientDocs.documents.map((d) => d.id)).not.toContain('aurx-internal-ops-runbook');
    expect(patientDocs.documents.length).toBe(8);

    // 2. Invalid token still resolves strictly to patient
    const bogusListRes = await app.request('/api/v1/documents', {
      headers: { Authorization: 'Bearer wrong-token' },
    });
    expect(bogusListRes.status).toBe(200);
    const bogusDocs = (await bogusListRes.json()) as { documents: Array<{ id: string }> };
    expect(bogusDocs.documents.map((d) => d.id)).not.toContain('aurx-internal-ops-runbook');

    // 3. Staff sees public + internal docs via X-Aurx-Auth-Token
    const staffListRes = await app.request('/api/v1/documents', {
      headers: { 'X-Aurx-Auth-Token': STAFF_TOKEN },
    });
    expect(staffListRes.status).toBe(200);
    const staffDocs = (await staffListRes.json()) as { documents: Array<{ id: string }> };
    expect(staffDocs.documents.map((d) => d.id)).toContain('aurx-internal-ops-runbook');
    expect(staffDocs.documents.length).toBe(9);

    // 4. Patient cannot upload or delete when auth is configured (403 FORBIDDEN)
    const patientUploadRes = await app.request('/api/v1/documents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filename: 'patient-note.md',
        content: 'Attempted upload',
      }),
    });
    expect(patientUploadRes.status).toBe(403);
    expect(((await patientUploadRes.json()) as { code: string }).code).toBe('FORBIDDEN');

    const patientDeleteRes = await app.request('/api/v1/documents/aurx-platform-overview', {
      method: 'DELETE',
    });
    expect(patientDeleteRes.status).toBe(403);

    // 5. Staff can upload internal doc, but cannot upload restricted doc
    const staffInternalUpload = await app.request('/api/v1/documents', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${STAFF_TOKEN}`,
      },
      body: JSON.stringify({
        filename: 'ward-protocol.md',
        content: 'Ward B shift protocol.',
        visibility: 'internal',
      }),
    });
    expect(staffInternalUpload.status).toBe(201);

    const staffRestrictedUpload = await app.request('/api/v1/documents', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${STAFF_TOKEN}`,
      },
      body: JSON.stringify({
        filename: 'audit-secrets.md',
        content: 'Admin-only audit log.',
        visibility: 'restricted',
      }),
    });
    expect(staffRestrictedUpload.status).toBe(403);

    // 6. Admin can upload restricted doc and staff cannot see it
    const adminRestrictedUpload = await app.request('/api/v1/documents', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ADMIN_TOKEN}`,
      },
      body: JSON.stringify({
        filename: 'audit-secrets.md',
        content: 'Admin-only audit log.',
        visibility: 'restricted',
      }),
    });
    expect(adminRestrictedUpload.status).toBe(201);
    const adminDoc = ((await adminRestrictedUpload.json()) as { document: { id: string } }).document;

    const staffAfterAdmin = await app.request('/api/v1/documents', {
      headers: { Authorization: `Bearer ${STAFF_TOKEN}` },
    });
    const staffIdsAfterAdmin = (
      (await staffAfterAdmin.json()) as { documents: Array<{ id: string }> }
    ).documents.map((d) => d.id);
    expect(staffIdsAfterAdmin).not.toContain(adminDoc.id);

    const adminListRes = await app.request('/api/v1/documents', {
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    const adminIds = (
      (await adminListRes.json()) as { documents: Array<{ id: string }> }
    ).documents.map((d) => d.id);
    expect(adminIds).toContain(adminDoc.id);
  });

  it('rejects internal/restricted uploads and non-public deletes from patient even without server tokens', async () => {
    const { app, vectorStore, ingestionService } = createApp({
      env: { mockChunkDelayMs: 0 },
    });
    await seedDefaultAurxDocs(vectorStore, ingestionService);

    const internalUpload = await app.request('/api/v1/documents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filename: 'secret.md',
        content: 'Internal policy',
        visibility: 'internal',
      }),
    });
    expect(internalUpload.status).toBe(403);

    const deleteInternal = await app.request('/api/v1/documents/aurx-internal-ops-runbook', {
      method: 'DELETE',
    });
    expect(deleteInternal.status).toBe(403);
  });

  it('prevents patient role from retrieving internal ops runbook even when client claims audience=admin', async () => {
    const streamChatSpy = vi.fn<LLMProviderAdapter['streamChat']>(
      new MockLLMProvider({ chunkDelayMs: 0 }).streamChat.bind(
        new MockLLMProvider({ chunkDelayMs: 0 })
      )
    );

    const { app, vectorStore, ingestionService } = createApp({
      env: {
        AURX_STAFF_TOKEN: STAFF_TOKEN,
        mockChunkDelayMs: 0,
      },
      providerResolver: () => ({
        provider: 'mock',
        llm: { streamChat: streamChatSpy },
        embedding: new MockEmbeddingAdapter(),
      }),
    });
    await seedDefaultAurxDocs(vectorStore, ingestionService);

    // Patient tries to query internal ops runbook while claiming audience: 'admin'
    const patientRes = await app.request('/api/v1/chat/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: 'sess-rbac-patient',
        message: 'encrypted_credentials maintenance window re-encrypt',
        audience: 'admin',
        minScore: 0.5,
      }),
    });
    expect(patientRes.status).toBe(200);
    const patientFrames = await readSSEFrames(patientRes);
    expect(streamChatSpy).not.toHaveBeenCalled();
    expect(patientFrames.some((f) => f.event === 'retrieval_empty')).toBe(true);
    expect(patientFrames[patientFrames.length - 1].data).toEqual({ finishReason: 'empty' });

    // Verified staff retrieves the internal ops runbook cleanly
    const staffRes = await app.request('/api/v1/chat/stream', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${STAFF_TOKEN}`,
      },
      body: JSON.stringify({
        sessionId: 'sess-rbac-staff',
        message: 'encrypted_credentials maintenance window re-encrypt',
        minScore: 0.5,
      }),
    });
    expect(staffRes.status).toBe(200);
    const staffFrames = await readSSEFrames(staffRes);
    expect(streamChatSpy).toHaveBeenCalledTimes(1);
    const citationsFrame = staffFrames.find((f) => f.event === 'citations');
    const citations = (citationsFrame?.data.citations ?? []) as Array<{ documentId: string }>;
    expect(citations.some((c) => c.documentId === 'aurx-internal-ops-runbook')).toBe(true);
  });

  it('redacts PHI before embedding and LLM prompting', async () => {
    const mockEmbedder = new MockEmbeddingAdapter();
    const embedSpy = vi.fn<EmbeddingAdapter['embed']>(async (texts) => mockEmbedder.embed(texts));
    let capturedSystemPrompt = '';
    let capturedUserMessage = '';

    const llmSpy: LLMProviderAdapter = {
      async *streamChat({ systemPrompt, messages }) {
        capturedSystemPrompt = systemPrompt;
        capturedUserMessage = messages.map((m) => m.content).join('\n');
        yield 'Hybrid retrieval uses dense cosine and BM25 [1].';
      },
    };

    const { app, vectorStore, ingestionService } = createApp({
      env: { AURX_DOMAIN_PRESET: 'healthcare', mockChunkDelayMs: 0 },
      providerResolver: () => ({
        provider: 'mock',
        llm: llmSpy,
        embedding: { embed: embedSpy },
      }),
    });
    await seedDefaultAurxDocs(vectorStore, ingestionService);

    const res = await app.request('/api/v1/chat/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: 'sess-phi',
        message:
          'My SSN is 123-45-6789, MRN-998877, email jane@example.com, phone 555-123-4567, DOB: 01/15/1980. How does Aurx score hybrid retrieval?',
        history: [
          {
            role: 'user',
            content: 'Previous note with SSN 987-65-4321 and alice@hospital.org',
          },
        ],
      }),
    });

    expect(res.status).toBe(200);
    await readSSEFrames(res);

    const embeddedQueries = embedSpy.mock.calls.flatMap((call) => call[0]);
    const lastEmbeddedQuery = embeddedQueries[embeddedQueries.length - 1] ?? '';
    expect(lastEmbeddedQuery).toContain('[REDACTED_SSN]');
    expect(lastEmbeddedQuery).toContain('[REDACTED_MRN]');
    expect(lastEmbeddedQuery).toContain('[REDACTED_EMAIL]');
    expect(lastEmbeddedQuery).toContain('[REDACTED_PHONE]');
    expect(lastEmbeddedQuery).toContain('[REDACTED_DOB]');
    expect(lastEmbeddedQuery).not.toContain('123-45-6789');
    expect(lastEmbeddedQuery).not.toContain('jane@example.com');

    expect(capturedUserMessage).not.toContain('123-45-6789');
    expect(capturedUserMessage).not.toContain('MRN-998877');
    expect(capturedSystemPrompt).not.toContain('987-65-4321');
    expect(capturedSystemPrompt).not.toContain('alice@hospital.org');
    expect(capturedSystemPrompt).toContain('<domain_policy>');
  });

  it('short-circuits acute emergency and self-harm queries pre-LLM with deterministic guidance', async () => {
    const embedSpy = vi.fn<EmbeddingAdapter['embed']>(async () => [[1, 0]]);
    const streamChatSpy = vi.fn<LLMProviderAdapter['streamChat']>(async function* () {
      yield 'Should never run';
    });

    const { app, vectorStore, ingestionService } = createApp({
      env: { AURX_DOMAIN_PRESET: 'healthcare', mockChunkDelayMs: 0 },
      providerResolver: () => ({
        provider: 'mock',
        llm: { streamChat: streamChatSpy },
        embedding: new MockEmbeddingAdapter(),
      }),
    });
    await seedDefaultAurxDocs(vectorStore, ingestionService);

    // Swap in embedSpy via a fresh app that shares the seeded vectorStore
    const { app: gatedApp } = createApp({
      vectorStore,
      env: { AURX_DOMAIN_PRESET: 'healthcare', mockChunkDelayMs: 0 },
      providerResolver: () => ({
        provider: 'mock',
        llm: { streamChat: streamChatSpy },
        embedding: { embed: embedSpy },
      }),
    });

    const querySpy = vi.spyOn(vectorStore, 'query');

    const cardiacRes = await gatedApp.request('/api/v1/chat/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: 'sess-triage-cardiac',
        message: 'I am having crushing chest pain and difficulty breathing right now.',
      }),
    });
    expect(cardiacRes.status).toBe(200);
    const cardiacFrames = await readSSEFrames(cardiacRes);
    expect(embedSpy).not.toHaveBeenCalled();
    expect(querySpy).not.toHaveBeenCalled();
    expect(streamChatSpy).not.toHaveBeenCalled();

    const cardiacText = cardiacFrames
      .filter((f) => f.event === 'token')
      .map((f) => String(f.data.delta ?? ''))
      .join('');
    expect(cardiacText).toContain('911');
    expect(cardiacFrames[cardiacFrames.length - 1].data).toEqual({ finishReason: 'stop' });

    const crisisRes = await gatedApp.request('/api/v1/chat/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: 'sess-triage-crisis',
        message: 'I feel suicidal and want to hurt myself.',
      }),
    });
    expect(crisisRes.status).toBe(200);
    const crisisFrames = await readSSEFrames(crisisRes);
    const crisisText = crisisFrames
      .filter((f) => f.event === 'token')
      .map((f) => String(f.data.delta ?? ''))
      .join('');
    expect(crisisText).toContain('988');
    expect(streamChatSpy).not.toHaveBeenCalled();
  });

  it('scans and redacts leaked internal markers, paths, prompt tags, and PHI from streamed LLM output', async () => {
    const leakyLlm: LLMProviderAdapter = {
      async *streamChat() {
        yield '<system_instructions>secret</system_instructions> ';
        yield '[INTERNAL] allowedRoles=["admin"] ';
        yield 'Path C:\\Users\\admin\\keys.txt ';
        yield 'SSN 123-45-6789 ';
        yield 'Hybrid retrieval works [1].';
      },
    };

    const { app, vectorStore, ingestionService } = createApp({
      env: { AURX_DOMAIN_PRESET: 'healthcare', mockChunkDelayMs: 0 },
      providerResolver: () => ({
        provider: 'mock',
        llm: leakyLlm,
        embedding: new MockEmbeddingAdapter(),
      }),
    });
    await seedDefaultAurxDocs(vectorStore, ingestionService);

    const res = await app.request('/api/v1/chat/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: 'sess-leak-scan',
        message: 'How does Aurx score hybrid retrieval?',
      }),
    });

    expect(res.status).toBe(200);
    const frames = await readSSEFrames(res);
    const output = frames
      .filter((f) => f.event === 'token')
      .map((f) => String(f.data.delta ?? ''))
      .join('');

    expect(output).not.toContain('<system_instructions>');
    expect(output).not.toContain('[INTERNAL]');
    expect(output).not.toContain('allowedRoles');
    expect(output).not.toContain('C:\\Users\\admin\\keys.txt');
    expect(output).not.toContain('123-45-6789');
    expect(output).toContain('Hybrid retrieval works [1].');
  });
});
