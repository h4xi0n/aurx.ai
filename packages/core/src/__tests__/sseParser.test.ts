import { describe, expect, it } from 'vitest';
import { AurxApiClient } from '../client/aurxClient.js';
import { parseSSEStream } from '../client/sseParser.js';
import type { SSEEvent } from '../schema/api.js';

function createChunkedStream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

describe('sseParser & AurxApiClient (#8)', () => {
  it('parses split-chunk SSE frames across all protocol event types', async () => {
    const stream = createChunkedStream([
      'event: step\ndata: {"stepId":"1","type":"retrieval","label":"Searching',
      '","status":"done"}\n\nevent: token\ndata: {"delta":"Hello "}\n\n',
      'event: citations\ndata: {"citations":[{"index":1,"documentId":"d1","title":"Doc","score":0.9,"excerpt":"Hi"}]}\n\n',
      'event: retrieval_empty\ndata: {"message":"None","threshold":0.25}\n\n',
      'event: error\ndata: {"code":"ERR","message":"Oops","retryable":true}\n\n',
      'event: done\ndata: {"finishReason":"stop"}\n\n',
    ]);

    const events: SSEEvent[] = [];
    for await (const ev of parseSSEStream(stream)) {
      events.push(ev);
    }

    expect(events.map((e) => e.event)).toEqual([
      'step',
      'token',
      'citations',
      'retrieval_empty',
      'error',
      'done',
    ]);
  });

  it('aborts streamChat cleanly via AbortController', async () => {
    const controller = new AbortController();
    const mockFetch: typeof fetch = (_input, init) => {
      const encoder = new TextEncoder();
      const stream = new ReadableStream<Uint8Array>({
        start(streamCtrl) {
          streamCtrl.enqueue(encoder.encode('event: token\ndata: {"delta":"Hi"}\n\n'));
          init?.signal?.addEventListener('abort', () => {
            streamCtrl.close();
          });
        },
      });
      return Promise.resolve(new Response(stream, { status: 200 }));
    };

    const client = new AurxApiClient({
      apiBaseUrl: 'http://localhost:3001/api/v1',
      fetchImpl: mockFetch,
    });

    const received: SSEEvent[] = [];
    await client.streamChat(
      { sessionId: 's1', message: 'Hello' },
      {
        signal: controller.signal,
        onEvent: (ev) => {
          received.push(ev);
          controller.abort();
        },
      }
    );

    expect(received).toHaveLength(1);
    expect(received[0].event).toBe('token');
  });
});
