import type { AurxTelemetryEvent } from '@aurx/core';
import { CanvasParticleOrb } from './CanvasParticleOrb.js';
import { withBasePath } from '../routing.js';

export interface HeroProps {
  backendOnline: boolean | null;
  theme: 'light' | 'dark';
  onOpenChat: () => void;
  onCtaClick: (ctaId: string) => void;
  onTelemetry?: (event: AurxTelemetryEvent) => void;
  onNavigate?: (path: string) => void;
}

export function Hero({
  backendOnline,
  theme,
  onOpenChat,
  onCtaClick,
  onNavigate,
}: HeroProps) {
  const statusLabel =
    backendOnline === null
      ? 'Checking API status...'
      : backendOnline
        ? 'Live Server Connected'
        : 'Demo Replay Ready';

  const handleOpenAssistant = () => {
    onCtaClick('hero_open_chat');
    onOpenChat();
  };

  return (
    <section id="top" className="landing-hero">
      <div className="landing-container landing-hero-grid">
        <div className="landing-hero-copy">
          <div className="landing-status-pill" data-testid="backend-status-badge">
            <span
              className={`landing-status-dot ${
                backendOnline ? 'landing-status-dot--live' : 'landing-status-dot--demo'
              }`}
              aria-hidden="true"
            />
            <span>{statusLabel}</span>
          </div>

          <h1 className="landing-hero-title">
            Your AI Engineering Teammate That Knows Your Entire Codebase.
          </h1>

          <p className="landing-hero-subtitle">
            AURX.AI connects GitHub repositories and Google Drive engineering docs
            into a hybrid AST + FTS5 + vector index with 4-tier epistemic honesty,
            pre-retrieval multi-tenant RBAC, and embeddable React &amp; Web Component SDKs.
          </p>

          <div className="landing-hero-actions">
            <button
              type="button"
              className="landing-btn landing-btn--primary"
              onClick={handleOpenAssistant}
              data-testid="hero-open-chat-btn"
            >
              Ask AURX.AI Live
            </button>
            <a
              href={withBasePath('/app')}
              className="landing-btn"
              onClick={(e) => {
                onCtaClick('hero_workspace');
                if (onNavigate) {
                  e.preventDefault();
                  onNavigate('/app');
                }
              }}
              data-testid="hero-workspace-btn"
            >
              Launch Workspace
            </a>
            <a
              href="#quickstart"
              className="landing-btn"
              onClick={() => onCtaClick('hero_quickstart')}
              data-testid="hero-quickstart-btn"
            >
              View SDK Quickstart
            </a>
          </div>

          <div className="landing-hero-chips" aria-label="Architecture highlights">
            <span className="landing-chip">AST Code + Doc Chunking</span>
            <span className="landing-chip">GitHub + Google Drive Sync</span>
            <span className="landing-chip">4-Tier Epistemic Honesty</span>
            <span className="landing-chip">
              <code>&lt;aurx-chat&gt;</code> Shadow DOM
            </span>
          </div>
        </div>

        <div className="landing-hero-visual">
          <CanvasParticleOrb theme={theme} />
        </div>
      </div>
    </section>
  );
}
