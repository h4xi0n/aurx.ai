import {
  Component,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ErrorInfo,
  type ReactNode,
} from 'react';
import {
  AurxApiClient,
  PendingQueue,
  SessionStore,
  validateAurxConfig,
  type Citation,
  type AurxConfig,
  type ThemeMode,
} from '@aurx/core';
import { useAurxChat } from '../hooks/useAurxChat.js';
import { useAurxSession } from '../hooks/useAurxSession.js';
import { useViewportBreakpoint } from '../hooks/useViewportBreakpoint.js';
import { ChatHeader } from './ChatHeader.js';
import { CitationInspector } from './CitationInspector.js';
import { ComposerBar } from './ComposerBar.js';
import { AurxErrorCard } from './AurxErrorCard.js';
import { KnowledgeSourcesPanel } from './KnowledgeSourcesPanel.js';
import { MessageList } from './MessageList.js';
import { OfflineQueueBanner } from './OfflineQueueBanner.js';
import { SessionSidebar } from './SessionSidebar.js';

/** Props for {@link AurxChat}. */
export interface AurxChatProps {
  /** Raw SDK configuration object validated via `validateAurxConfig`. */
  config: unknown;
  className?: string;
  /** Forces the compact mobile-width layout (`370px`, `mobile` breakpoint) regardless of host container width. */
  compact?: boolean;
  /** Hides the built-in `<ChatHeader />` when embedded inside a host shell with its own title bar. */
  hideHeader?: boolean;
  /** Pre-fills the composer draft when mounted or when the prompt changes. */
  initialPrompt?: string;
  /** Notifies host when the active composer draft changes (user input, session switch, or cleared on send). */
  onDraftChange?: (draft: string) => void;
  apiClient?: AurxApiClient;
  sessionStore?: SessionStore;
  pendingQueue?: PendingQueue;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class AurxErrorBoundary extends Component<
  { children: ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message || 'Unexpected UI error.' };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Error captured in isolated Aurx boundary without crashing host app
  }

  render() {
    if (this.state.hasError) {
      return (
        <AurxErrorCard
          title="Aurx UI Error"
          errorMessage={this.state.message}
        />
      );
    }
    return this.props.children;
  }
}

interface ValidatedAurxChatProps {
  config: AurxConfig;
  className?: string;
  compact?: boolean;
  hideHeader?: boolean;
  initialPrompt?: string;
  onDraftChange?: (draft: string) => void;
  apiClient?: AurxApiClient;
  sessionStore?: SessionStore;
  pendingQueue?: PendingQueue;
}

const THEME_ORDER: ThemeMode[] = ['light', 'dark', 'system'];

function ValidatedAurxChat({
  config,
  className,
  compact,
  hideHeader,
  initialPrompt,
  onDraftChange,
  apiClient: injectedClient,
  sessionStore,
  pendingQueue,
}: ValidatedAurxChatProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const initStartRef = useRef<number>(
    typeof performance !== 'undefined' ? performance.now() : Date.now()
  );
  const viewport = useViewportBreakpoint(rootRef, { forceCompact: compact });

  const [theme, setTheme] = useState<ThemeMode>(config.theme);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(viewport.isDesktop);
  const [sourcesOpen, setSourcesOpen] = useState<boolean>(false);
  const [selectedCitation, setSelectedCitation] = useState<Citation | null>(null);

  useEffect(() => {
    setTheme(config.theme);
  }, [config.theme]);

  useEffect(() => {
    setSidebarOpen(viewport.isDesktop);
  }, [viewport.isDesktop]);

  useEffect(() => {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const duration = Math.max(0, Math.round(now - initStartRef.current));
    config.onTelemetry?.({
      type: 'aurx_sdk_initialized',
      platform: viewport.telemetryViewport,
      theme: config.theme,
      status: 'success',
      init_duration_ms: duration,
    });
    // Emit once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const apiClient = useMemo(
    () =>
      injectedClient ??
      new AurxApiClient({
        apiBaseUrl: config.apiBaseUrl,
        timeoutMs: config.timeoutMs,
        authToken: config.authToken,
      }),
    [injectedClient, config.apiBaseUrl, config.timeoutMs, config.authToken]
  );

  const session = useAurxSession({ sessionStore, pendingQueue });
  const chat = useAurxChat({
    config,
    session,
    apiClient,
    viewport: viewport.telemetryViewport,
  });

  // Capture phase lets CitationInspector consume Escape before outer host modal listeners
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && selectedCitation) {
        event.preventDefault();
        event.stopPropagation();
        setSelectedCitation(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true });
  }, [selectedCitation]);

  const handleOpenCitation = (citation: Citation) => {
    setSelectedCitation(citation);
    config.onTelemetry?.({
      type: 'aurx_citation_opened',
      session_id: session.activeSessionId,
      citation_index: citation.index,
      source_type: 'document',
      viewport: viewport.telemetryViewport,
    });
  };

  const handleCycleTheme = () => {
    setTheme((prev) => {
      const idx = THEME_ORDER.indexOf(prev);
      return THEME_ORDER[(idx + 1) % THEME_ORDER.length];
    });
  };

  return (
    <div
      ref={rootRef}
      className={className ? `aurx-root ${className}` : 'aurx-root'}
      data-aurx-theme={theme}
      data-viewport={viewport.breakpoint}
      data-testid="aurx-chat-root"
    >
      <div className="aurx-shell">
        <SessionSidebar
          sessions={session.sessions}
          activeSessionId={session.activeSessionId}
          isDesktop={viewport.isDesktop}
          isOpen={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          onSelectSession={session.selectSession}
          onCreateSession={() => void session.createSession()}
          onDeleteSession={(id) => void session.deleteSession(id)}
        />

        <div className="aurx-main">
          {!hideHeader ? (
            <ChatHeader
              agentName={config.agentName}
              provider={config.modelProvider}
              theme={theme}
              sourcesCount={config.knowledgeSources.length}
              onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
              onOpenSources={() => setSourcesOpen(true)}
              onCycleTheme={handleCycleTheme}
            />
          ) : null}

          <OfflineQueueBanner
            isOffline={chat.isOffline}
            pendingCount={session.pendingPrompts.length}
            onRetry={() => void chat.retryOfflineQueue()}
          />

          <MessageList
            messages={session.activeSession.messages}
            welcomeMessage={config.welcomeMessage}
            starterPrompts={config.starterPrompts}
            onSelectStarterPrompt={(prompt) => void chat.sendMessage(prompt)}
            onOpenCitation={handleOpenCitation}
            onRetry={() => void chat.retryLast()}
          />

          <ComposerBar
            uiState={chat.uiState}
            sessionId={session.activeSessionId}
            initialPrompt={initialPrompt}
            onDraftChange={onDraftChange}
            onSend={(prompt) => void chat.sendMessage(prompt)}
            onStop={chat.stopStreaming}
          />
        </div>

        <CitationInspector
          citation={selectedCitation}
          breakpoint={viewport.breakpoint}
          onClose={() => setSelectedCitation(null)}
        />
      </div>

      <KnowledgeSourcesPanel
        isOpen={sourcesOpen}
        config={config}
        apiClient={apiClient}
        onClose={() => setSourcesOpen(false)}
      />
    </div>
  );
}

/**
 * Declarative AURX.AI RAG Chatbot component with built-in config validation,
 * isolated error boundary, adaptive Desktop/Tablet/Mobile layout, and streaming citations.
 */
export function AurxChat(props: AurxChatProps) {
  const validation = useMemo(() => validateAurxConfig(props.config), [props.config]);

  useEffect(() => {
    if (!validation.ok && props.config && typeof props.config === 'object') {
      const maybeTelemetry = (props.config as { onTelemetry?: unknown }).onTelemetry;
      if (typeof maybeTelemetry === 'function') {
        (maybeTelemetry as (e: unknown) => void)({
          type: 'aurx_sdk_initialized',
          platform: 'desktop',
          theme: 'system',
          status: 'error',
          init_duration_ms: 0,
        });
      }
    }
  }, [validation, props.config]);

  if (!validation.ok) {
    return <AurxErrorCard issues={validation.issues} />;
  }

  return (
    <AurxErrorBoundary>
      <ValidatedAurxChat
        config={validation.config}
        className={props.className}
        compact={props.compact}
        hideHeader={props.hideHeader}
        initialPrompt={props.initialPrompt}
        onDraftChange={props.onDraftChange}
        apiClient={props.apiClient}
        sessionStore={props.sessionStore}
        pendingQueue={props.pendingQueue}
      />
    </AurxErrorBoundary>
  );
}
