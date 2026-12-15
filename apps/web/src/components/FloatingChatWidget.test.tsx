import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FloatingChatWidget } from './FloatingChatWidget.js';
import { DemoFallbackApiClient } from '../data/demoReplay.js';

describe('FloatingChatWidget header behavior', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }))
    );
  });

  it('hides inner AurxChat header in compact mode and shows it when expanded', async () => {
    const apiClient = new DemoFallbackApiClient({
      apiBaseUrl: '/api/v1',
      onFallback: vi.fn(),
    });

    const { container } = render(
      <FloatingChatWidget
        isOpen
        onOpenChange={vi.fn()}
        theme="light"
        apiClient={apiClient}
        modelProvider="mock"
        replayActive={false}
        replayReason={null}
        forceReplay={false}
        onToggleForceReplay={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('floating-chat-dialog')).toBeInTheDocument();
    });

    expect(container.querySelector('.floating-chat-chrome')).not.toBeNull();
    expect(container.querySelector('.aurx-header')).toBeNull();

    fireEvent.click(screen.getByTestId('floating-chat-expand'));

    await waitFor(() => {
      expect(container.querySelector('.aurx-header')).not.toBeNull();
    });

    fireEvent.click(screen.getByTestId('floating-chat-expand'));

    await waitFor(() => {
      expect(container.querySelector('.aurx-header')).toBeNull();
    });
  });

  it('preserves unsent composer draft across close/reopen cycles and clears on send', async () => {
    const apiClient = new DemoFallbackApiClient({
      apiBaseUrl: '/api/v1',
      onFallback: vi.fn(),
    });
    const onOpenChange = vi.fn();

    const { rerender } = render(
      <FloatingChatWidget
        isOpen
        onOpenChange={onOpenChange}
        theme="light"
        apiClient={apiClient}
        modelProvider="mock"
        replayActive={false}
        replayReason={null}
        forceReplay={false}
        onToggleForceReplay={vi.fn()}
      />
    );

    const textarea = await screen.findByLabelText('Message input');
    fireEvent.change(textarea, { target: { value: 'Unsent multi-line draft' } });
    expect(textarea).toHaveValue('Unsent multi-line draft');

    // Close widget
    rerender(
      <FloatingChatWidget
        isOpen={false}
        onOpenChange={onOpenChange}
        theme="light"
        apiClient={apiClient}
        modelProvider="mock"
        replayActive={false}
        replayReason={null}
        forceReplay={false}
        onToggleForceReplay={vi.fn()}
      />
    );

    // Reopen widget
    rerender(
      <FloatingChatWidget
        isOpen
        onOpenChange={onOpenChange}
        theme="light"
        apiClient={apiClient}
        modelProvider="mock"
        replayActive={false}
        replayReason={null}
        forceReplay={false}
        onToggleForceReplay={vi.fn()}
      />
    );

    const reopenedTextarea = await screen.findByLabelText('Message input');
    expect(reopenedTextarea).toHaveValue('Unsent multi-line draft');

    // Send clears the draft
    const sendBtn = screen.getByRole('button', { name: 'Send message' });
    expect(sendBtn).toBeEnabled();
    fireEvent.click(sendBtn);
    await waitFor(() => {
      expect(reopenedTextarea).toHaveValue('');
    });
  });

  it('yields expanded Tab focus trap when an inner dialog is open inside floating-chat-body', async () => {
    const apiClient = new DemoFallbackApiClient({
      apiBaseUrl: '/api/v1',
      onFallback: vi.fn(),
    });

    render(
      <FloatingChatWidget
        isOpen
        onOpenChange={vi.fn()}
        theme="light"
        apiClient={apiClient}
        modelProvider="mock"
        replayActive={false}
        replayReason={null}
        forceReplay={false}
        onToggleForceReplay={vi.fn()}
      />
    );

    fireEvent.click(await screen.findByTestId('floating-chat-expand'));

    const sourcesBtn = await screen.findByRole('button', { name: 'Knowledge Sources' });
    fireEvent.click(sourcesBtn);

    const innerDialog = await screen.findByRole('dialog', { name: 'Knowledge Sources' });
    expect(innerDialog).toBeInTheDocument();

    const closeInnerBtn = screen.getByRole('button', { name: 'Close knowledge sources' });
    closeInnerBtn.focus();
    expect(document.activeElement).toBe(closeInnerBtn);

    const tabEvent = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(tabEvent);

    // Outer FloatingChatWidget trap must not preventDefault or steal focus from inner modal
    expect(tabEvent.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(closeInnerBtn);
  });
});
