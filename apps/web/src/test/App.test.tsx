import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App.js';
import { STARTER_PROMPTS } from '../components/FloatingChatWidget.js';
import { QUICKSTART_STORAGE_KEY } from '../data/snippets.js';

function stubMatchMedia(reducedMotion = false) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('prefers-reduced-motion') ? reducedMotion : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }))
  );
}

describe('WEB-02 AURX.AI landing page & FloatingChatWidget', () => {
  beforeEach(() => {
    window.localStorage.clear();
    stubMatchMedia(false);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new Error('Offline in unit test'))
    );
  });

  it('renders white/light AURX.AI landing structure with orb, story, 4 process steps, 3 capabilities, and quickstart', async () => {
    render(<App />);

    const root = screen.getByTestId('aurx-landing-root');
    expect(root).toHaveAttribute('data-theme', 'light');
    expect(screen.getByTestId('hero-particle-orb')).toBeInTheDocument();
    expect(document.querySelector('#story')).not.toBeNull();
    expect(screen.getByTestId('process-steps').querySelectorAll('.process-step')).toHaveLength(4);
    expect(screen.getByTestId('feature-grid').querySelectorAll('.feature-card')).toHaveLength(3);
    expect(screen.getByTestId('floating-chat-fab')).toBeInTheDocument();
    const pill = screen.getByTestId('floating-chat-pill');
    expect(pill).toBeInTheDocument();
    expect(pill).toHaveAttribute(
      'aria-label',
      expect.stringContaining(STARTER_PROMPTS[0])
    );
    expect(screen.getByTestId('quickstart-code-block')).toHaveAttribute('tabindex', '0');
    document.querySelectorAll('pre.story-code').forEach((pre) => {
      expect(pre).toHaveAttribute('tabindex', '0');
    });

    await waitFor(() => {
      expect(screen.getByTestId('backend-status-badge')).toHaveTextContent(
        'Demo Replay Ready'
      );
    });
  });

  it('persists Quickstart tab selection and shows Copied feedback', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    render(<App />);

    const wcTab = screen.getByTestId('quickstart-tab-web-component');
    await user.click(wcTab);

    expect(wcTab).toHaveAttribute('aria-selected', 'true');
    expect(window.localStorage.getItem(QUICKSTART_STORAGE_KEY)).toBe('web-component');
    expect(screen.getByTestId('quickstart-code-block')).toHaveTextContent('<aurx-chat');

    await user.click(screen.getByTestId('quickstart-copy-btn'));
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('quickstart-copy-btn')).toHaveTextContent('Copied');
  });

  it('opens compact FloatingChatWidget from triggers, focuses composer, and restores focus on Escape', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByTestId('hero-open-chat-btn'));

    const dialog = screen.getByTestId('floating-chat-dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'false');

    const chatRoot = screen.getByTestId('aurx-chat-root');
    expect(chatRoot).toHaveAttribute('data-viewport', 'mobile');

    const composer = screen.getByLabelText('Message input');
    await waitFor(() => {
      expect(composer).toHaveFocus();
    });

    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('floating-chat-dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('hero-open-chat-btn')).toHaveFocus();

    // Open via pill pre-fills composer with active starter prompt and close falls back to FAB
    const pill = screen.getByTestId('floating-chat-pill');
    expect(pill).toHaveTextContent(STARTER_PROMPTS[0]);
    await user.click(pill);
    expect(screen.getByTestId('floating-chat-dialog')).toBeInTheDocument();
    expect(screen.getByLabelText('Message input')).toHaveValue(STARTER_PROMPTS[0]);
    await user.click(screen.getByTestId('floating-chat-close'));
    expect(screen.queryByTestId('floating-chat-dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('floating-chat-fab')).toHaveFocus();

    // Open via navbar CTA opens empty composer
    await user.click(screen.getByTestId('navbar-open-chat'));
    expect(screen.getByTestId('floating-chat-dialog')).toBeInTheDocument();
    expect(screen.getByLabelText('Message input')).toHaveValue('');
  });

  it('respects layered Escape when inner Knowledge Sources dialog is open', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByTestId('floating-chat-fab'));
    expect(screen.getByTestId('floating-chat-dialog')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Sources/i }));
    expect(screen.getByTestId('aurx-knowledge-sources-panel')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('aurx-knowledge-sources-panel')).not.toBeInTheDocument();
    expect(screen.getByTestId('floating-chat-dialog')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('floating-chat-dialog')).not.toBeInTheDocument();
  });

  it('prevents wheel scroll chaining and renders static orb/pill under prefers-reduced-motion', async () => {
    stubMatchMedia(true);
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame');
    const user = userEvent.setup();

    render(<App />);

    expect(screen.getByTestId('floating-chat-pill')).toHaveTextContent(
      STARTER_PROMPTS[0]
    );
    expect(rafSpy).not.toHaveBeenCalled();

    await user.click(screen.getByTestId('floating-chat-fab'));
    const dialog = screen.getByTestId('floating-chat-dialog');
    const wheelEvent = new WheelEvent('wheel', {
      deltaY: 120,
      bubbles: true,
      cancelable: true,
    });
    dialog.dispatchEvent(wheelEvent);
    expect(wheelEvent.defaultPrevented).toBe(true);

    rafSpy.mockRestore();
  });

  it('toggles desktop expanded workspace and runs offline Demo Replay with aurx-* citations', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByTestId('floating-chat-fab'));
    const dialog = screen.getByTestId('floating-chat-dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'false');

    await user.click(screen.getByTestId('floating-chat-expand'));
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByTestId('aurx-chat-root')).toHaveAttribute('data-viewport', 'desktop');

    const composer = screen.getByLabelText('Message input');
    await user.type(composer, 'How do I configure webhook retries?');
    await user.click(screen.getByRole('button', { name: /Send/i }));

    await waitFor(
      () => {
        expect(screen.getByTestId('demo-replay-banner')).toBeInTheDocument();
      },
      { timeout: 4000 }
    );

    await waitFor(
      () => {
        expect(dialog).toHaveTextContent('exponential backoff');
      },
      { timeout: 4000 }
    );

    // Closing resets isExpanded
    fireEvent.click(screen.getByTestId('floating-chat-close'));
    expect(screen.queryByTestId('floating-chat-dialog')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('floating-chat-fab'));
    expect(screen.getByTestId('floating-chat-dialog')).toHaveAttribute(
      'aria-modal',
      'false'
    );
  });

  it('shows Replay: On (disabled when offline), traps focus in expanded modal, and collapses on backdrop click', async () => {
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId('backend-status-badge')).toHaveTextContent(
        'Demo Replay Ready'
      );
    });

    await user.click(screen.getByTestId('floating-chat-fab'));
    const replayToggle = screen.getByTestId('toggle-demo-replay');
    expect(replayToggle).toHaveTextContent('Replay: On');
    expect(replayToggle).toBeDisabled();
    expect(replayToggle).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('demo-replay-banner')).toBeInTheDocument();

    // Expand modal
    const background = screen.getByTestId('landing-background-content');
    expect(background).not.toHaveAttribute('inert');
    expect(background).not.toHaveAttribute('aria-hidden');

    await user.click(screen.getByTestId('floating-chat-expand'));
    const dialog = screen.getByTestId('floating-chat-dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(background).toHaveAttribute('inert');
    expect(background).toHaveAttribute('aria-hidden', 'true');

    // Focus trap wraps Tab from last element to first element inside dialog
    const closeBtn = screen.getByTestId('floating-chat-close');
    const expandBtn = screen.getByTestId('floating-chat-expand');
    const sendBtn = screen.getByRole('button', { name: 'Send message' });
    // Note: Send button is disabled when empty, so focusable elements end at textarea or last enabled button
    const textarea = screen.getByLabelText('Message input');
    textarea.focus();
    expect(textarea).toHaveFocus();
    await user.keyboard('{Tab}');
    expect(dialog.contains(document.activeElement)).toBe(true);

    // Shift+Tab from first focusable wraps to last focusable inside dialog
    expandBtn.focus();
    await user.keyboard('{Shift>}{Tab}{/Shift}');
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(closeBtn).toBeInTheDocument();
    expect(sendBtn).toBeDisabled();

    // Clicking backdrop directly collapses expanded modal to compact
    const backdrop = screen.getByTestId('floating-chat-backdrop');
    fireEvent.click(backdrop);
    expect(screen.getByTestId('floating-chat-dialog')).toHaveAttribute(
      'aria-modal',
      'false'
    );
    expect(background).not.toHaveAttribute('inert');
    expect(background).not.toHaveAttribute('aria-hidden');
  });

  it('allows toggling Replay: Off <-> Replay: On when backend is online', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ ok: true, provider: 'mock' }),
      })
    );
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId('backend-status-badge')).toHaveTextContent(
        'Live Server Connected'
      );
    });

    await user.click(screen.getByTestId('floating-chat-fab'));
    const replayToggle = screen.getByTestId('toggle-demo-replay');
    expect(replayToggle).toBeEnabled();
    expect(replayToggle).toHaveTextContent('Replay: Off');
    expect(replayToggle).toHaveAttribute('aria-pressed', 'false');

    await user.click(replayToggle);
    expect(replayToggle).toHaveTextContent('Replay: On');
    expect(replayToggle).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('demo-replay-banner')).toBeInTheDocument();
  });

  it('(#9) displays active nvidia-nim provider badge in FloatingChatWidget when backend reports nvidia-nim', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ ok: true, provider: 'nvidia-nim', indexedDocs: 9, indexedChunks: 27 }),
      })
    );
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId('backend-status-badge')).toHaveTextContent(
        'Live Server Connected'
      );
    });

    expect(STARTER_PROMPTS).toContain('How does NVIDIA NIM power AURX.AI?');
    await user.click(screen.getByTestId('floating-chat-fab'));
    expect(screen.getByTestId('floating-chat-provider-badge')).toHaveTextContent('nvidia-nim');
  });

  it('recovers from 429 fallback replay back to live mode in a single click', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/health')) {
        return new Response(JSON.stringify({ ok: true, provider: 'nvidia-nim' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/chat/stream')) {
        return new Response('rate limited', { status: 429 });
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId('backend-status-badge')).toHaveTextContent(
        'Live Server Connected'
      );
    });

    await user.click(screen.getByTestId('floating-chat-fab'));
    expect(screen.getByTestId('floating-chat-provider-badge')).toHaveTextContent('nvidia-nim');

    const composer = screen.getByLabelText('Message input');
    await user.type(composer, 'Trigger rate limit');
    await user.click(screen.getByRole('button', { name: /Send/i }));

    await waitFor(() => {
      expect(screen.getByTestId('demo-replay-banner')).toBeInTheDocument();
    });

    const replayToggle = screen.getByTestId('toggle-demo-replay');
    expect(replayToggle).toHaveTextContent('Replay: On');
    expect(replayToggle).toHaveAttribute('aria-pressed', 'true');

    await user.click(replayToggle);
    expect(replayToggle).toHaveTextContent('Replay: Off');
    expect(replayToggle).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByTestId('demo-replay-banner')).not.toBeInTheDocument();
    expect(screen.getByTestId('floating-chat-provider-badge')).toHaveTextContent('nvidia-nim');
  });
});
