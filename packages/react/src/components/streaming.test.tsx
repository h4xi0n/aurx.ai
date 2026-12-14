import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AurxApiClient,
  MemoryKeyValueBackend,
  PendingQueue,
  SessionStore,
  type SSEEvent,
} from '@aurx/core';
import { AurxChat } from './AurxChat.js';
import { MessageList } from './MessageList.js';

function createMockStreamClient(events: SSEEvent[]): AurxApiClient {
  const client = new AurxApiClient({ fetchImpl: vi.fn() });
  vi.spyOn(client, 'streamChat').mockImplementation(async (_req, options) => {
    for (const event of events) {
      if (options.signal?.aborted) break;
      options.onEvent(event);
    }
  });
  return client;
}

describe('#13 Streaming, Citations & Sanitization', () => {
  beforeEach(() => {
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(16);
      return 1;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('batches tokens into aria-live="polite", collapses steps to "Thought & Sources", opens CitationInspector, and strips XSS', async () => {
    const onTelemetry = vi.fn();
    const client = createMockStreamClient([
      {
        event: 'step',
        data: {
          stepId: 's1',
          type: 'retrieval',
          label: 'Searching knowledge base',
          status: 'done',
          detail: 'Found 1 match',
        },
      },
      {
        event: 'token',
        data: {
          delta:
            'Aurx uses hybrid search [1]. <script>alert(1)</script><img src=x onerror=alert(1)>',
        },
      },
      {
        event: 'citations',
        data: {
          citations: [
            {
              index: 1,
              documentId: 'doc-arch',
              title: 'RAG Architecture',
              score: 0.92,
              excerpt: 'Hybrid dense + BM25 retrieval <script>evil()</script>',
              location: 'Section 2',
            },
          ],
        },
      },
      {
        event: 'done',
        data: { finishReason: 'stop' },
      },
    ]);

    render(
      <AurxChat
        config={{
          agentName: 'Aurx Test',
          modelProvider: 'mock',
          theme: 'light',
          knowledgeSources: [],
          onTelemetry,
        }}
        apiClient={client}
        sessionStore={new SessionStore(new MemoryKeyValueBackend())}
        pendingQueue={new PendingQueue(new MemoryKeyValueBackend())}
      />
    );

    const input = screen.getByLabelText('Message input');
    fireEvent.change(input, { target: { value: 'How does retrieval work?' } });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: false });

    await waitFor(() => {
      const markdownNode = document.querySelector('.aurx-markdown[data-status="complete"]');
      expect(markdownNode).not.toBeNull();
      expect(markdownNode?.textContent).toContain('Aurx uses hybrid search [1].');
      expect(markdownNode?.innerHTML).not.toContain('<script');
      expect(markdownNode?.innerHTML).not.toContain('onerror');
    });

    // AgentStepsAccordion collapses to "Thought & Sources" when complete
    const accordionToggle = screen.getByRole('button', { name: /Thought & Sources/i });
    expect(accordionToggle).toHaveAttribute('aria-expanded', 'false');

    // Clicking [1] opens CitationInspector & emits aurx_citation_opened
    const citationBtn = screen.getByRole('button', { name: /\[1\] RAG Architecture/i });
    await act(async () => {
      fireEvent.click(citationBtn);
    });

    const inspector = screen.getByTestId('aurx-citation-inspector');
    expect(inspector).toBeInTheDocument();
    expect(inspector.textContent).toContain('Hybrid dense + BM25 retrieval');
    expect(inspector.innerHTML).not.toContain('<script');

    expect(onTelemetry).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'aurx_citation_opened',
        citation_index: 1,
      })
    );
  });

  it('skips auto-scroll on initial empty mount and never calls scrollIntoView', () => {
    const scrollIntoViewSpy = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrollIntoViewSpy,
    });

    render(
      <MessageList
        messages={[]}
        welcomeMessage="Welcome"
        starterPrompts={['Starter 1']}
        onSelectStarterPrompt={vi.fn()}
        onOpenCitation={vi.fn()}
        onRetry={vi.fn()}
      />
    );

    const list = screen.getByTestId('aurx-message-list');
    expect(list).toBeInTheDocument();
    expect(scrollIntoViewSpy).not.toHaveBeenCalled();
  });

  it('scrolls only scrollContainerRef when near bottom and pauses when scrolled up', () => {
    const scrollIntoViewSpy = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrollIntoViewSpy,
    });

    const baseMessage = {
      id: 'm1',
      role: 'assistant' as const,
      content: 'First chunk',
      createdAt: '2026-12-11T00:00:00.000Z',
      status: 'streaming' as const,
    };

    const { rerender } = render(
      <MessageList
        messages={[]}
        onSelectStarterPrompt={vi.fn()}
        onOpenCitation={vi.fn()}
        onRetry={vi.fn()}
      />
    );

    const list = screen.getByTestId('aurx-message-list');
    const scrollToSpy = vi.fn();
    let currentScrollTop = 520;
    Object.defineProperty(list, 'scrollHeight', { configurable: true, get: () => 1000 });
    Object.defineProperty(list, 'clientHeight', { configurable: true, get: () => 480 });
    Object.defineProperty(list, 'scrollTop', {
      configurable: true,
      get: () => currentScrollTop,
      set: (v: number) => {
        currentScrollTop = v;
      },
    });
    Object.defineProperty(list, 'scrollTo', {
      configurable: true,
      value: scrollToSpy,
    });

    // Near bottom (distanceFromBottom = 1000 - 520 - 480 = 0 <= 80)
    rerender(
      <MessageList
        messages={[baseMessage]}
        onSelectStarterPrompt={vi.fn()}
        onOpenCitation={vi.fn()}
        onRetry={vi.fn()}
      />
    );

    expect(scrollIntoViewSpy).not.toHaveBeenCalled();
    expect(scrollToSpy).toHaveBeenCalledWith({
      top: 1000,
      behavior: 'auto',
    });

    // Simulate user scrolling up (distanceFromBottom = 1000 - 100 - 480 = 420 > 80)
    scrollToSpy.mockClear();
    currentScrollTop = 100;
    fireEvent.scroll(list);

    rerender(
      <MessageList
        messages={[{ ...baseMessage, content: 'First chunk + more tokens' }]}
        onSelectStarterPrompt={vi.fn()}
        onOpenCitation={vi.fn()}
        onRetry={vi.fn()}
      />
    );

    expect(scrollToSpy).not.toHaveBeenCalled();
    expect(scrollIntoViewSpy).not.toHaveBeenCalled();

    // Appending a new user turn (e.g. [user, assistant]) resets auto-scroll to bottom
    const userTurn = {
      id: 'u2',
      role: 'user' as const,
      content: 'Follow-up question',
      createdAt: '2026-12-11T00:01:00.000Z',
      status: 'complete' as const,
    };
    const assistantTurn = {
      id: 'm2',
      role: 'assistant' as const,
      content: '',
      createdAt: '2026-12-11T00:01:01.000Z',
      status: 'streaming' as const,
    };
    rerender(
      <MessageList
        messages={[
          { ...baseMessage, content: 'First chunk + more tokens', status: 'complete' },
          userTurn,
          assistantTurn,
        ]}
        onSelectStarterPrompt={vi.fn()}
        onOpenCitation={vi.fn()}
        onRetry={vi.fn()}
      />
    );

    expect(scrollToSpy).toHaveBeenCalledWith({
      top: 1000,
      behavior: 'auto',
    });

    // Clearing messages resets auto-scroll for the next conversation
    scrollToSpy.mockClear();
    currentScrollTop = 100;
    fireEvent.scroll(list);
    rerender(
      <MessageList
        messages={[]}
        onSelectStarterPrompt={vi.fn()}
        onOpenCitation={vi.fn()}
        onRetry={vi.fn()}
      />
    );
    rerender(
      <MessageList
        messages={[baseMessage]}
        onSelectStarterPrompt={vi.fn()}
        onOpenCitation={vi.fn()}
        onRetry={vi.fn()}
      />
    );

    expect(scrollToSpy).toHaveBeenCalledWith({
      top: 1000,
      behavior: 'auto',
    });
  });
});
