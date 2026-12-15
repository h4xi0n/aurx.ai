import { useEffect, useMemo, useRef, useState } from 'react';
import type { AurxTelemetryEvent, ModelProvider } from '@aurx/core';
import { AurxChat } from '@aurx/react';
import { resolveApiBaseUrl } from '../api/platformClient.js';
import type { DemoFallbackApiClient } from '../data/demoReplay.js';

/** Rotating starter prompts displayed on the launcher pill and pre-filled when clicked. */
export const STARTER_PROMPTS = [
  'How do I configure webhook retries?',
  'How does NVIDIA NIM power AURX.AI?',
  'How does AURX.AI prevent hallucinations?',
  'How do I embed <aurx-chat>?',
] as const;

/** Props for {@link FloatingChatWidget}. */
export interface FloatingChatWidgetProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  theme: 'light' | 'dark';
  apiClient: DemoFallbackApiClient;
  modelProvider: ModelProvider;
  backendOnline?: boolean | null;
  replayActive: boolean;
  replayReason: string | null;
  forceReplay: boolean;
  onToggleForceReplay: () => void;
  onExpandedChange?: (expanded: boolean) => void;
  onTelemetry?: (event: AurxTelemetryEvent) => void;
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => {
      if (el.closest('[hidden], [aria-hidden="true"]')) return false;
      const style = window.getComputedStyle(el);
      return style.display !== 'none' && style.visibility !== 'hidden';
    }
  );
}

/**
 * Bottom-right floating AURX.AI chat launcher (rotating prompt pill + FAB) and
 * 370x560 compact / expandable modal dialog hosting {@link AurxChat}, with
 * focus management, Escape layering, wheel-scroll isolation, and Demo Replay toggle.
 */
export function FloatingChatWidget({
  isOpen,
  onOpenChange,
  theme,
  apiClient,
  modelProvider,
  backendOnline = null,
  replayActive,
  replayReason,
  forceReplay,
  onToggleForceReplay,
  onExpandedChange,
  onTelemetry,
}: FloatingChatWidgetProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [promptIndex, setPromptIndex] = useState(0);
  const [isPillPaused, setIsPillPaused] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [initialPrompt, setInitialPrompt] = useState<string | undefined>(undefined);
  const [restoredDraft, setRestoredDraft] = useState<string | undefined>(undefined);

  const fabButtonRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const triggerElementRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const draftRef = useRef('');

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(query.matches);
    const handleChange = (event: MediaQueryListEvent) => {
      setPrefersReducedMotion(event.matches);
    };
    query.addEventListener?.('change', handleChange);
    return () => query.removeEventListener?.('change', handleChange);
  }, []);

  // Rotate complete starter prompts without shrinking the pill hit target
  useEffect(() => {
    if (isOpen || isPillPaused || prefersReducedMotion) {
      return;
    }

    const timer = window.setInterval(() => {
      setPromptIndex((prev) => (prev + 1) % STARTER_PROMPTS.length);
    }, 3200);

    return () => window.clearInterval(timer);
  }, [isOpen, isPillPaused, prefersReducedMotion]);

  useEffect(() => {
    onExpandedChange?.(isOpen && isExpanded);
  }, [isOpen, isExpanded, onExpandedChange]);

  // Focus management: focus composer on open, restore focus to trigger (or FAB fallback) on close
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      wasOpenRef.current = true;
      const active = document.activeElement;
      triggerElementRef.current =
        active instanceof HTMLElement && active !== document.body ? active : null;

      const timer = window.setTimeout(() => {
        const textarea = dialogRef.current?.querySelector<HTMLTextAreaElement>(
          'textarea[aria-label="Message input"]'
        );
        if (textarea) {
          textarea.focus({ preventScroll: true });
        } else {
          closeButtonRef.current?.focus({ preventScroll: true });
        }
      }, 0);
      return () => window.clearTimeout(timer);
    }

    if (!isOpen && wasOpenRef.current) {
      wasOpenRef.current = false;
      setIsExpanded(false);
      setInitialPrompt(undefined);
      // Preserve unsent draft across widget close/reopen since AurxChat unmounts when closed
      setRestoredDraft(draftRef.current || undefined);
      const returnTarget = triggerElementRef.current;
      triggerElementRef.current = null;
      if (returnTarget && returnTarget.isConnected) {
        returnTarget.focus({ preventScroll: true });
      } else {
        fabButtonRef.current?.focus({ preventScroll: true });
      }
    }
  }, [isOpen]);

  // Focus trap when expanded desktop modal (aria-modal="true") is open
  useEffect(() => {
    if (!isOpen || !isExpanded) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const dialog = dialogRef.current;
      if (!dialog) return;

      // Yield Tab trapping to inner AurxChat modals (e.g., KnowledgeSourcesPanel)
      if (dialog.querySelector('.floating-chat-body [role="dialog"]')) {
        return;
      }

      const focusables = getFocusableElements(dialog);
      if (focusables.length === 0) {
        event.preventDefault();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;

      if (event.shiftKey) {
        if (!active || active === first || !dialog.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (!active || active === last || !dialog.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);
    return () => document.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, isExpanded]);

  // Layered Escape handling (respects inner dialogs and citation inspector)
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const dialog = dialogRef.current;
      if (!dialog) return;

      const body = dialog.querySelector('.floating-chat-body');
      const hasInnerDialog = Boolean(body?.querySelector('[role="dialog"]'));
      const hasCitationInspector = Boolean(
        dialog.querySelector('[data-testid="aurx-citation-inspector"]')
      );
      if (hasInnerDialog || hasCitationInspector) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      onOpenChange(false);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onOpenChange]);

  // Wheel-event isolation to prevent page scroll chaining
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!isOpen || !dialog) return;

    const handleWheel = (event: WheelEvent) => {
      if (event.deltaY === 0 || event.ctrlKey || event.metaKey) return;

      let node = event.target as HTMLElement | null;
      while (node && node !== dialog) {
        if (node instanceof HTMLElement) {
          const style = window.getComputedStyle(node);
          const overflowY = style.overflowY;
          const canScroll =
            (overflowY === 'auto' || overflowY === 'scroll') &&
            node.scrollHeight > node.clientHeight;

          if (canScroll) {
            const atTop = node.scrollTop <= 0 && event.deltaY < 0;
            const atBottom =
              node.scrollTop + node.clientHeight >= node.scrollHeight - 1 &&
              event.deltaY > 0;
            if (!atTop && !atBottom) {
              return;
            }
            event.preventDefault();
            return;
          }
        }
        node = node.parentElement;
      }

      event.preventDefault();
    };

    dialog.addEventListener('wheel', handleWheel, { passive: false });
    return () => dialog.removeEventListener('wheel', handleWheel);
  }, [isOpen]);

  const chatConfig = useMemo(
    () => ({
      agentName: 'AURX.AI Assistant',
      apiBaseUrl: resolveApiBaseUrl(),
      modelProvider,
      theme,
      welcomeMessage:
        'Ask anything about AURX.AI — Hybrid RAG, NVIDIA NIM, pre-retrieval RBAC, webhook retries, or SDK setup.',
      starterPrompts: [...STARTER_PROMPTS],
      // Public subset of DEFAULT_AURX_DOCS (excludes internal ops runbook)
      knowledgeSources: [
        {
          id: 'aurx-platform-overview',
          title: 'aurx-platform-overview.md',
          type: 'document' as const,
          visibility: 'public' as const,
        },
        {
          id: 'aurx-rag-epistemic-pipeline',
          title: 'aurx-rag-epistemic-pipeline.md',
          type: 'document' as const,
          visibility: 'public' as const,
        },
        {
          id: 'aurx-sdk-integration',
          title: 'aurx-sdk-integration.md',
          type: 'document' as const,
          visibility: 'public' as const,
        },
        {
          id: 'aurx-connectors-sync',
          title: 'aurx-connectors-sync.md',
          type: 'document' as const,
          visibility: 'public' as const,
        },
        {
          id: 'aurx-security-rbac',
          title: 'aurx-security-rbac.md',
          type: 'document' as const,
          visibility: 'public' as const,
        },
        {
          id: 'aurx-llm-nvidia-nim',
          title: 'aurx-llm-nvidia-nim.md',
          type: 'document' as const,
          visibility: 'public' as const,
        },
        {
          id: 'aurx-api-reference',
          title: 'aurx-api-reference.md',
          type: 'document' as const,
          visibility: 'public' as const,
        },
        {
          id: 'aurx-deployment-pricing',
          title: 'aurx-deployment-pricing.md',
          type: 'document' as const,
          visibility: 'public' as const,
        },
      ],
      onTelemetry,
    }),
    [modelProvider, theme, onTelemetry]
  );

  const handleOpenTrigger = (source: string) => {
    const viewport =
      typeof window !== 'undefined' && window.innerWidth < 768
        ? 'mobile'
        : 'desktop';
    onTelemetry?.({
      type: 'aurx_marketing_cta_clicked',
      cta_id: source,
      framework_tab: 'react',
      viewport,
    });
    if (source === 'floating_chat_pill') {
      setInitialPrompt(
        prefersReducedMotion ? STARTER_PROMPTS[0] : STARTER_PROMPTS[promptIndex]
      );
    } else {
      setInitialPrompt(undefined);
    }
    onOpenChange(true);
  };

  const pillText = prefersReducedMotion
    ? STARTER_PROMPTS[0]
    : STARTER_PROMPTS[promptIndex];
  const isServerOffline = backendOnline === false;
  const isReplayOn = forceReplay || replayActive || isServerOffline;

  return (
    <div className="floating-chat-root">
      {!isOpen && (
        <div className="floating-chat-launcher">
          <button
            type="button"
            className="floating-chat-pill"
            data-testid="floating-chat-pill"
            aria-label={`Open AURX.AI assistant chat: ${pillText}`}
            onPointerEnter={() => setIsPillPaused(true)}
            onPointerLeave={() => setIsPillPaused(false)}
            onPointerDown={() => setIsPillPaused(true)}
            onMouseEnter={() => setIsPillPaused(true)}
            onMouseLeave={() => setIsPillPaused(false)}
            onFocus={() => setIsPillPaused(true)}
            onBlur={() => setIsPillPaused(false)}
            onClick={() => handleOpenTrigger('floating_chat_pill')}
          >
            <span className="floating-chat-pill-text">{pillText}</span>
            {!prefersReducedMotion && (
              <span className="floating-chat-caret" aria-hidden="true" />
            )}
          </button>

          <button
            ref={fabButtonRef}
            type="button"
            className="floating-chat-fab"
            data-testid="floating-chat-fab"
            aria-label="Open AURX.AI assistant"
            aria-expanded="false"
            aria-controls="aurx-floating-dialog"
            onClick={() => handleOpenTrigger('floating_chat_fab')}
          >
            <span aria-hidden="true">A</span>
          </button>
        </div>
      )}

      {isOpen && (
        <div
          className={isExpanded ? 'floating-chat-backdrop' : undefined}
          data-testid={isExpanded ? 'floating-chat-backdrop' : undefined}
          onClick={(event) => {
            if (isExpanded && event.target === event.currentTarget) {
              setIsExpanded(false);
            }
          }}
        >
          <div
            ref={dialogRef}
            id="aurx-floating-dialog"
            role="dialog"
            aria-modal={isExpanded ? 'true' : 'false'}
            aria-label="AURX.AI Live RAG Assistant"
            data-testid="floating-chat-dialog"
            className={
              isExpanded
                ? 'floating-chat-dialog floating-chat-dialog--expanded'
                : 'floating-chat-dialog'
            }
          >
            <div className="floating-chat-chrome">
              <div className="floating-chat-chrome-title">
                <span className="floating-chat-dot" aria-hidden="true" />
                <span>AURX.AI Live</span>
                {!isReplayOn && modelProvider !== 'mock' && (
                  <span
                    className="floating-chat-replay-badge"
                    data-testid="floating-chat-provider-badge"
                    title={`Active model provider: ${modelProvider}`}
                  >
                    {modelProvider}
                  </span>
                )}
                {isReplayOn && (
                  <span
                    className="floating-chat-replay-badge"
                    data-testid="demo-replay-banner"
                    title={
                      replayReason ??
                      (isServerOffline
                        ? 'Server offline — Demo Replay Mode active'
                        : 'Demo Replay Mode active')
                    }
                  >
                    Replay
                  </span>
                )}
              </div>

              <div className="floating-chat-chrome-actions">
                <button
                  type="button"
                  className="floating-chat-icon-btn"
                  data-testid="toggle-demo-replay"
                  aria-pressed={isReplayOn}
                  aria-label={
                    isServerOffline
                      ? 'Demo Replay On (server offline)'
                      : isReplayOn
                        ? 'Demo Replay On'
                        : 'Demo Replay Off'
                  }
                  disabled={isServerOffline}
                  onClick={onToggleForceReplay}
                  title={
                    isServerOffline
                      ? 'Server offline — Demo Replay Mode is active'
                      : 'Toggle offline Demo Replay Mode'
                  }
                >
                  {isReplayOn ? 'Replay: On' : 'Replay: Off'}
                </button>
                <button
                  type="button"
                  className="floating-chat-icon-btn floating-chat-expand-btn"
                  data-testid="floating-chat-expand"
                  aria-label={
                    isExpanded ? 'Collapse chat workspace' : 'Expand chat workspace'
                  }
                  onClick={() => setIsExpanded((prev) => !prev)}
                >
                  {isExpanded ? 'Compact' : 'Expand'}
                </button>
                <button
                  ref={closeButtonRef}
                  type="button"
                  className="floating-chat-icon-btn"
                  data-testid="floating-chat-close"
                  aria-label="Close AURX.AI assistant"
                  onClick={() => onOpenChange(false)}
                >
                  Close
                </button>
              </div>
            </div>

            <div className="floating-chat-body">
              <AurxChat
                config={chatConfig}
                compact={!isExpanded}
                hideHeader={!isExpanded}
                initialPrompt={initialPrompt ?? restoredDraft}
                onDraftChange={(nextDraft) => {
                  draftRef.current = nextDraft;
                  if (!nextDraft && restoredDraft) {
                    setRestoredDraft(undefined);
                  }
                }}
                apiClient={apiClient}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
