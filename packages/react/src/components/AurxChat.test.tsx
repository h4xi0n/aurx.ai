import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AurxApiClient, MemoryKeyValueBackend, PendingQueue, SessionStore } from '@aurx/core';
import { AurxChat } from './AurxChat.js';
import { ComposerBar } from './ComposerBar.js';

describe('#12 <AurxChat /> & <AurxErrorCard />', () => {
  it('mounts branding, theme, welcome message, starter prompts and emits aurx_sdk_initialized', () => {
    const onTelemetry = vi.fn();
    const sessionStore = new SessionStore(new MemoryKeyValueBackend());
    const pendingQueue = new PendingQueue(new MemoryKeyValueBackend());
    const apiClient = new AurxApiClient({
      fetchImpl: vi.fn(),
    });

    render(
      <AurxChat
        config={{
          agentName: 'Aurx Docs Assistant',
          modelProvider: 'mock',
          theme: 'dark',
          welcomeMessage: 'Welcome to Aurx!',
          starterPrompts: ['How does Aurx work?', 'Explain citations'],
          knowledgeSources: [
            { id: 'doc-1', title: 'Architecture Guide', type: 'document', visibility: 'public' },
          ],
          onTelemetry,
        }}
        apiClient={apiClient}
        sessionStore={sessionStore}
        pendingQueue={pendingQueue}
      />
    );

    const root = screen.getByTestId('aurx-chat-root');
    expect(root).toHaveAttribute('data-aurx-theme', 'dark');
    expect(screen.getByText('Aurx Docs Assistant')).toBeInTheDocument();
    expect(screen.getByText('Welcome to Aurx!')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'How does Aurx work?' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Explain citations' })).toBeInTheDocument();

    expect(onTelemetry).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'aurx_sdk_initialized',
        theme: 'dark',
        status: 'success',
      })
    );
  });

  it('mounts sanitized <AurxErrorCard /> on invalid config without crashing host', () => {
    render(
      <AurxChat
        config={{
          agentName: '',
          modelProvider: 'invalid-provider-sk-1234567890abcdefghijklmnop',
          knowledgeSources: [],
          theme: 'light',
        }}
      />
    );

    const errorCard = screen.getByTestId('aurx-error-card');
    expect(errorCard).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Aurx Configuration Error');
    expect(errorCard.textContent).not.toContain('sk-1234567890abcdefghijklmnop');
  });

  it('forces compact mobile viewport when compact={true} even in desktop jsdom', () => {
    const onTelemetry = vi.fn();
    render(
      <AurxChat
        compact
        config={{
          agentName: 'Aurx Compact',
          modelProvider: 'mock',
          theme: 'light',
          knowledgeSources: [],
          onTelemetry,
        }}
      />
    );

    const root = screen.getByTestId('aurx-chat-root');
    expect(root).toHaveAttribute('data-viewport', 'mobile');
    expect(onTelemetry).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'aurx_sdk_initialized',
        platform: 'mobile',
        status: 'success',
      })
    );
  });

  it('omits <ChatHeader /> when hideHeader={true} while keeping messages and composer', () => {
    const sessionStore = new SessionStore(new MemoryKeyValueBackend());
    const pendingQueue = new PendingQueue(new MemoryKeyValueBackend());
    const apiClient = new AurxApiClient({ fetchImpl: vi.fn() });

    const { container } = render(
      <AurxChat
        hideHeader
        config={{
          agentName: 'Hidden Header Bot',
          modelProvider: 'mock',
          theme: 'light',
          welcomeMessage: 'Hello without header',
          knowledgeSources: [],
        }}
        apiClient={apiClient}
        sessionStore={sessionStore}
        pendingQueue={pendingQueue}
      />
    );

    expect(container.querySelector('.aurx-header')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Knowledge Sources' })).toBeNull();
    expect(screen.getByText('Hello without header')).toBeInTheDocument();
    expect(screen.getByLabelText('Message input')).toBeInTheDocument();
  });

  it('renders <AurxErrorCard /> safely when hideHeader is set with invalid config', () => {
    render(
      <AurxChat
        hideHeader
        config={{
          agentName: '',
          modelProvider: 'mock',
          knowledgeSources: [],
          theme: 'light',
        }}
      />
    );

    expect(screen.getByTestId('aurx-error-card')).toBeInTheDocument();
  });
});

describe('<ComposerBar /> auto-grow & placeholder', () => {
  it('renders single-line placeholder and disables Send for empty/whitespace input', () => {
    const onSend = vi.fn();
    render(
      <ComposerBar uiState="idle" onSend={onSend} onStop={vi.fn()} />
    );

    const textarea = screen.getByLabelText('Message input') as HTMLTextAreaElement;
    expect(textarea).toHaveAttribute('placeholder', 'Ask about your knowledge base...');

    const sendBtn = screen.getByRole('button', { name: 'Send message' });
    expect(sendBtn).toBeDisabled();

    fireEvent.change(textarea, { target: { value: '   \n  ' } });
    expect(sendBtn).toBeDisabled();
  });

  it('auto-grows height up to 140px cap, toggles overflowY, and resets on submit', () => {
    const onSend = vi.fn();
    render(
      <ComposerBar uiState="idle" onSend={onSend} onStop={vi.fn()} />
    );

    const textarea = screen.getByLabelText('Message input') as HTMLTextAreaElement;
    let mockScrollHeight = 44;
    Object.defineProperty(textarea, 'scrollHeight', {
      configurable: true,
      get: () => mockScrollHeight,
    });

    // 1-line baseline
    fireEvent.change(textarea, { target: { value: 'Hi' } });
    expect(textarea.style.height).toBe('44px');
    expect(textarea.style.overflowY).toBe('hidden');

    // Just below cap (139px)
    mockScrollHeight = 139;
    fireEvent.change(textarea, { target: { value: 'Line 1\nLine 2\nLine 3' } });
    expect(textarea.style.height).toBe('139px');
    expect(textarea.style.overflowY).toBe('hidden');

    // Exactly at cap (140px)
    mockScrollHeight = 140;
    fireEvent.change(textarea, { target: { value: 'Line 1\nLine 2\nLine 3\nLine 4' } });
    expect(textarea.style.height).toBe('140px');
    expect(textarea.style.overflowY).toBe('hidden');

    // Above cap (260px) -> clamped to 140px with overflowY: auto
    mockScrollHeight = 260;
    fireEvent.change(textarea, { target: { value: 'Very long multi-line message' } });
    expect(textarea.style.height).toBe('140px');
    expect(textarea.style.overflowY).toBe('auto');

    // Submit resets height and overflowY
    mockScrollHeight = 44;
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
    expect(onSend).toHaveBeenCalledWith('Very long multi-line message');
    expect(textarea.value).toBe('');
    expect(textarea.style.height).toBe('44px');
    expect(textarea.style.overflowY).toBe('hidden');
  });

  it('recomputes height and overflowY when ResizeObserver reports a width change', () => {
    let resizeCallback: ResizeObserverCallback | null = null;
    const disconnect = vi.fn();
    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        resizeCallback = cb;
      }
      observe() {}
      unobserve() {}
      disconnect = disconnect;
    }
    vi.stubGlobal('ResizeObserver', MockResizeObserver);

    try {
      const { unmount } = render(
        <ComposerBar uiState="idle" onSend={vi.fn()} onStop={vi.fn()} />
      );

      const textarea = screen.getByLabelText('Message input') as HTMLTextAreaElement;
      let mockScrollHeight = 44;
      Object.defineProperty(textarea, 'scrollHeight', {
        configurable: true,
        get: () => mockScrollHeight,
      });

      fireEvent.change(textarea, { target: { value: 'Long wrapped query' } });
      expect(textarea.style.height).toBe('44px');
      expect(textarea.style.overflowY).toBe('hidden');

      // Simulate narrowing to compact mode (width 640 -> 300) causing text to wrap past cap
      mockScrollHeight = 160;
      resizeCallback?.(
        [{ contentRect: { width: 300 } } as ResizeObserverEntry],
        {} as ResizeObserver
      );
      expect(textarea.style.height).toBe('140px');
      expect(textarea.style.overflowY).toBe('auto');

      // Simulate widening back to expanded mode (width 300 -> 640)
      mockScrollHeight = 48;
      resizeCallback?.(
        [{ contentRect: { width: 640 } } as ResizeObserverEntry],
        {} as ResizeObserver
      );
      expect(textarea.style.height).toBe('48px');
      expect(textarea.style.overflowY).toBe('hidden');

      unmount();
      expect(disconnect).toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('EMBED-01 compact Escape & citation dismissal', () => {
  it('closes CitationInspector on Escape in compact mode even when focus is outside aside', async () => {
    const sessionStore = new SessionStore(new MemoryKeyValueBackend());
    const pendingQueue = new PendingQueue(new MemoryKeyValueBackend());
    const apiClient = new AurxApiClient({ fetchImpl: vi.fn() });
    vi.spyOn(apiClient, 'streamChat').mockImplementation(async (_req, options) => {
      options.onEvent({ event: 'token', data: { delta: 'See source [1].' } });
      options.onEvent({
        event: 'citations',
        data: {
          citations: [
            {
              index: 1,
              documentId: 'doc-1',
              title: 'Guide',
              score: 0.9,
              excerpt: 'Citation snippet',
            },
          ],
        },
      });
      options.onEvent({ event: 'done', data: { messageId: 'm1', usage: { tokens: 10 } } });
    });

    render(
      <AurxChat
        compact
        config={{
          agentName: 'Compact Escape Bot',
          modelProvider: 'mock',
          theme: 'light',
          starterPrompts: ['Open citation'],
          knowledgeSources: [],
        }}
        apiClient={apiClient}
        sessionStore={sessionStore}
        pendingQueue={pendingQueue}
      />
    );

    expect(screen.getByTestId('aurx-chat-root')).toHaveAttribute('data-viewport', 'mobile');

    fireEvent.click(screen.getByRole('button', { name: 'Open citation' }));
    const chip = await screen.findByRole('button', { name: '[1] Guide' });
    fireEvent.click(chip);
    expect(screen.getByTestId('aurx-citation-inspector')).toBeInTheDocument();

    // Move focus outside the inspector (e.g. to document.body) and press Escape on window
    (document.activeElement as HTMLElement | null)?.blur?.();
    fireEvent.keyDown(window, { key: 'Escape' });

    expect(screen.queryByTestId('aurx-citation-inspector')).toBeNull();
  });
});
