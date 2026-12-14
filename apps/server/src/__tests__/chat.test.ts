import { describe, expect, it, vi } from 'vitest';
import type { LLMProviderAdapter } from '@aurx/core/adapters';
import { MockEmbeddingAdapter, MockLLMProvider } from '@aurx/core/rag';
import { createApp } from '../app.js';
import { seedDefaultAurxDocs } from '../seed/aurxDocs.js';

interface ParsedSSEFrame {
  event: string;
  data: Record<string, unknown>;
}

async function readSSEFrames(res: Response): Promise<{ frames: ParsedSSEFrame[]; firstByteMs: number }> {
  const start = performance.now();
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let raw = '';
  let firstByteMs = -1;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (firstByteMs < 0) {
      firstByteMs = performance.now() - start;
    }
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

  return { frames, firstByteMs };
}

describe('POST /api/v1/chat/stream (#10)', () => {
  it('streams step -> token -> citations -> done(stop) with <= 800ms TTFT on mock provider', async () => {
    const { app, vectorStore, ingestionService } = createApp({
      env: { mockChunkDelayMs: 0 },
    });
    await seedDefaultAurxDocs(vectorStore, ingestionService);

    const res = await app.request('/api/v1/chat/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: 'sess-1',
        message: 'How does Aurx score hybrid retrieval and minConfidence?',
      }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');

    const { frames, firstByteMs } = await readSSEFrames(res);
    expect(firstByteMs).toBeLessThanOrEqual(800);

    const eventNames = frames.map((f) => f.event);
    expect(eventNames[0]).toBe('step');
    expect(eventNames).toContain('token');
    expect(eventNames).toContain('citations');
    expect(eventNames[eventNames.length - 1]).toBe('done');

    const doneFrame = frames[frames.length - 1];
    expect(doneFrame.data).toEqual({ finishReason: 'stop' });

    const citationsFrame = frames.find((f) => f.event === 'citations');
    const citations = (citationsFrame?.data.citations ?? []) as Array<{ index: number }>;
    expect(citations.length).toBeGreaterThan(0);

    const fullText = frames
      .filter((f) => f.event === 'token')
      .map((f) => String(f.data.delta ?? ''))
      .join('');
    expect(fullText).toContain('[1]');
  });

  it('emits retrieval_empty and done(empty) without invoking LLM when query is below minScore', async () => {
    const streamChatSpy = vi.fn<LLMProviderAdapter['streamChat']>(async function* () {
      yield 'Should never be called';
    });

    const { app, vectorStore, ingestionService } = createApp({
      providerResolver: () => ({
        provider: 'mock',
        llm: { streamChat: streamChatSpy },
        embedding: new MockEmbeddingAdapter(),
      }),
    });
    await seedDefaultAurxDocs(vectorStore, ingestionService);

    const res = await app.request('/api/v1/chat/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: 'sess-empty',
        message: 'What is the enterprise Mars shipping SLA?',
        minScore: 0.95,
      }),
    });

    expect(res.status).toBe(200);
    const { frames } = await readSSEFrames(res);

    expect(streamChatSpy).not.toHaveBeenCalled();
    expect(frames.map((f) => f.event)).toEqual(['step', 'step', 'retrieval_empty', 'done']);
    expect(frames[2].data.threshold).toBe(0.95);
    expect(frames[3].data).toEqual({ finishReason: 'empty' });
  });

  it('fails fast with 400 PROVIDER_NOT_CONFIGURED without leaking env var names when cloud key is missing', async () => {
    const { app } = createApp({
      env: {
        AURX_DEFAULT_PROVIDER: 'mock',
        OPENAI_API_KEY: '',
        mockChunkDelayMs: 0,
      },
    });

    const res = await app.request('/api/v1/chat/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: 'sess-unconfigured',
        message: 'Hello',
        provider: 'openai',
      }),
    });

    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string; message: string };
    expect(body.code).toBe('PROVIDER_NOT_CONFIGURED');
    expect(body.message).not.toContain('OPENAI_API_KEY');
  });
});
