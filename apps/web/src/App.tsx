import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AurxTelemetryEvent, ModelProvider, ThemeMode } from '@aurx/core';
import { Navbar } from './components/Navbar.js';
import { Hero } from './components/Hero.js';
import { StorySection } from './components/StorySection.js';
import { ProcessSection } from './components/ProcessSection.js';
import { FeatureGrid } from './components/FeatureGrid.js';
import { QuickstartSection } from './components/QuickstartSection.js';
import { Footer } from './components/Footer.js';
import { FloatingChatWidget } from './components/FloatingChatWidget.js';
import { PricingSection } from './components/PricingSection.js';
import { DemoFallbackApiClient } from './data/demoReplay.js';
import { getStoredQuickstartTab, type QuickstartPlatform } from './data/snippets.js';
import { WorkspaceShell } from './workspace/WorkspaceShell.js';
import { resolveApiBaseUrl, type PlatformApiClient } from './api/platformClient.js';
import { stripBasePath, withBasePath } from './routing.js';

/** Props for {@link App}. */
export interface AppProps {
  onTelemetry?: (event: AurxTelemetryEvent) => void;
  initialPath?: string;
  platformClient?: PlatformApiClient;
}

/**
 * Root AURX.AI dual-surface application:
 * - `/` public marketing showcase + interactive {@link FloatingChatWidget}
 * - `/app/*` Engineering Intelligence Platform workspace
 */
export function App({ onTelemetry, initialPath, platformClient }: AppProps) {
  const [pathname, setPathname] = useState<string>(() => {
    if (initialPath) return stripBasePath(initialPath);
    if (typeof window !== 'undefined') return stripBasePath(window.location.pathname || '/');
    return '/';
  });
  const [theme, setTheme] = useState<Exclude<ThemeMode, 'system'>>('light');
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null);
  const [modelProvider, setModelProvider] = useState<ModelProvider>('mock');
  const [replayActive, setReplayActive] = useState<boolean>(false);
  const [replayReason, setReplayReason] = useState<string | null>(null);
  const [forceReplay, setForceReplay] = useState<boolean>(false);
  const [chatOpen, setChatOpen] = useState<boolean>(false);
  const [chatExpanded, setChatExpanded] = useState<boolean>(false);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      setPathname(stripBasePath(window.location.pathname || '/'));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigate = useCallback((nextPath: string) => {
    const normalized = stripBasePath(nextPath);
    setPathname(normalized);
    const fullPath = withBasePath(normalized);
    if (typeof window !== 'undefined' && window.location.pathname !== fullPath) {
      window.history.pushState({}, '', fullPath);
      window.scrollTo?.(0, 0);
    }
  }, []);

  const apiClient = useMemo(
    () =>
      new DemoFallbackApiClient({
        apiBaseUrl: resolveApiBaseUrl(),
        timeoutMs: 6000,
        onReplayActivated: (reason) => {
          setReplayActive(true);
          setReplayReason(reason);
        },
      }),
    []
  );

  useEffect(() => {
    const controller = new AbortController();
    void apiClient.checkBackendHealth(controller.signal).then((health) => {
      if (controller.signal.aborted) return;
      const isOnline = Boolean(health?.ok);
      setBackendOnline(isOnline);
      setModelProvider(isOnline && health?.provider ? health.provider : 'mock');
    });
    return () => controller.abort();
  }, [apiClient]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const handleToggleForceReplay = useCallback(() => {
    // Clear error/429-activated replay back to live mode before flipping manual forceReplay.
    if (replayActive && !forceReplay) {
      apiClient.setForceReplay(false);
      setReplayActive(false);
      setReplayReason(null);
      return;
    }
    setForceReplay((prev) => {
      const next = !prev;
      apiClient.setForceReplay(next);
      setReplayActive(next);
      setReplayReason(
        next ? 'Demo Replay Mode enabled manually' : null
      );
      return next;
    });
  }, [apiClient, replayActive, forceReplay]);

  const handleCtaClick = useCallback(
    (ctaId: string, frameworkTab?: QuickstartPlatform) => {
      const viewport =
        typeof window !== 'undefined' && window.innerWidth < 768
          ? 'mobile'
          : 'desktop';
      onTelemetry?.({
        type: 'aurx_marketing_cta_clicked',
        cta_id: ctaId,
        framework_tab: frameworkTab ?? getStoredQuickstartTab(),
        viewport,
      });
    },
    [onTelemetry]
  );

  const activeProvider: ModelProvider =
    backendOnline && !replayActive && !forceReplay ? modelProvider : 'mock';

  const isWorkspaceRoute = pathname === '/app' || pathname.startsWith('/app/');

  if (isWorkspaceRoute) {
    return (
      <WorkspaceShell
        pathname={pathname}
        theme={theme}
        apiClient={apiClient}
        modelProvider={activeProvider}
        backendOnline={backendOnline}
        replayActive={replayActive}
        replayReason={replayReason}
        forceReplay={forceReplay}
        onToggleForceReplay={handleToggleForceReplay}
        platformClient={platformClient}
        onToggleTheme={handleToggleTheme}
        onNavigate={navigate}
      />
    );
  }

  const isBackgroundInert = chatOpen && chatExpanded;

  return (
    <div className="landing-shell" data-theme={theme} data-testid="aurx-landing-root">
      <div
        data-testid="landing-background-content"
        inert={isBackgroundInert || undefined}
        aria-hidden={isBackgroundInert ? true : undefined}
      >
        <a href="#main-content" className="landing-skip-link">
          Skip to main content
        </a>
        <Navbar
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onOpenChat={() => setChatOpen(true)}
          onNavigate={navigate}
        />
        <main id="main-content">
          <Hero
            backendOnline={backendOnline}
            theme={theme}
            onOpenChat={() => setChatOpen(true)}
            onCtaClick={(id) => handleCtaClick(id)}
            onTelemetry={onTelemetry}
            onNavigate={navigate}
          />
          <StorySection />
          <ProcessSection />
          <FeatureGrid />
          <PricingSection onNavigate={navigate} onCtaClick={(id) => handleCtaClick(id)} />
          <QuickstartSection onCtaClick={handleCtaClick} />
        </main>
        <Footer onOpenChat={() => setChatOpen(true)} />
      </div>
      <FloatingChatWidget
        isOpen={chatOpen}
        onOpenChange={setChatOpen}
        theme={theme}
        apiClient={apiClient}
        modelProvider={activeProvider}
        backendOnline={backendOnline}
        replayActive={replayActive}
        replayReason={replayReason}
        forceReplay={forceReplay}
        onToggleForceReplay={handleToggleForceReplay}
        onExpandedChange={setChatExpanded}
        onTelemetry={onTelemetry}
      />
    </div>
  );
}
