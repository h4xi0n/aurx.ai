import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AurxApiClient, MemoryKeyValueBackend, PendingQueue, SessionStore } from '@aurx/core';
import { AurxChat } from './AurxChat.js';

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
});
