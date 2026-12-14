import { useEffect, useRef } from 'react';
import { sanitizeMarkdownHtml, type Citation } from '@aurx/core';
import { useFocusTrap } from '../hooks/useFocusTrap.js';
import type { ViewportBreakpoint } from '../hooks/useViewportBreakpoint.js';
import {
  formatCitationLocation,
  formatEpistemicTierLabel,
  isSafeExternalUrl,
} from '../utils/citations.js';

export interface CitationInspectorProps {
  citation: Citation | null;
  breakpoint: ViewportBreakpoint;
  onClose: () => void;
}

export function CitationInspector({
  citation,
  breakpoint,
  onClose,
}: CitationInspectorProps) {
  const containerRef = useRef<HTMLElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const swipeStartYRef = useRef<number | null>(null);
  const isModalOverlay = citation !== null && breakpoint !== 'desktop';

  useFocusTrap(containerRef, isModalOverlay, onClose);

  useEffect(() => {
    if (bodyRef.current) {
      bodyRef.current.scrollTop = 0;
    }
  }, [citation?.index, citation?.documentId]);

  if (!citation) return null;

  const panelClass =
    breakpoint === 'mobile'
      ? 'aurx-inspector-mobile'
      : breakpoint === 'tablet'
        ? 'aurx-inspector-tablet'
        : 'aurx-inspector-desktop';

  const safeExcerpt = sanitizeMarkdownHtml(citation.excerpt);

  const handleSwipeStart = (clientY: number) => {
    if (breakpoint !== 'mobile') return;
    swipeStartYRef.current = clientY;
  };

  const handleSwipeEnd = (clientY: number) => {
    if (breakpoint !== 'mobile' || swipeStartYRef.current === null) return;
    const deltaY = clientY - swipeStartYRef.current;
    swipeStartYRef.current = null;
    if (deltaY > 48) {
      onClose();
    }
  };

  const panel = (
    <aside
      ref={containerRef}
      className={panelClass}
      role={isModalOverlay ? 'dialog' : 'region'}
      aria-modal={isModalOverlay ? true : undefined}
      aria-label={`Citation ${citation.index} details`}
      data-testid="aurx-citation-inspector"
      data-presentation={breakpoint === 'mobile' ? 'bottom-sheet' : 'side-panel'}
    >
      {breakpoint === 'mobile' ? (
        <div
          className="aurx-sheet-handle"
          aria-hidden="true"
          onTouchStart={(e) => {
            if (e.touches[0]) handleSwipeStart(e.touches[0].clientY);
          }}
          onTouchEnd={(e) => {
            if (e.changedTouches[0]) handleSwipeEnd(e.changedTouches[0].clientY);
          }}
          onPointerDown={(e) => handleSwipeStart(e.clientY)}
          onPointerUp={(e) => handleSwipeEnd(e.clientY)}
        />
      ) : null}
      <div
        className="aurx-inspector-header"
        onTouchStart={(e) => {
          if (e.touches[0]) handleSwipeStart(e.touches[0].clientY);
        }}
        onTouchEnd={(e) => {
          if (e.changedTouches[0]) handleSwipeEnd(e.changedTouches[0].clientY);
        }}
      >
        <strong>
          Source [{citation.index}] — {citation.title}
        </strong>
        <button
          type="button"
          className="aurx-btn aurx-btn--ghost aurx-touch-target"
          onClick={onClose}
          aria-label="Close citation inspector"
        >
          ✕
        </button>
      </div>
      <div ref={bodyRef} className="aurx-inspector-body">
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <span className="aurx-badge">
            Confidence: {Math.round(citation.score * 100)}%
          </span>
          {citation.epistemicTier ? (
            <span
              className={`aurx-badge aurx-badge--${citation.epistemicTier}`}
              data-testid="aurx-citation-epistemic"
            >
              {formatEpistemicTierLabel(citation.epistemicTier)}
            </span>
          ) : null}
          {citation.location ? (
            <span className="aurx-badge">{citation.location}</span>
          ) : null}
        </div>
        {(citation.repoFullName ||
          citation.branch ||
          citation.filePath ||
          citation.commitSha ||
          citation.symbolName ||
          citation.sourceProvider ||
          isSafeExternalUrl(citation.externalUrl)) ? (
          <div
            className="aurx-citation-provenance"
            data-testid="aurx-citation-provenance"
          >
            {citation.repoFullName ? (
              <div className="aurx-citation-meta-row">
                <span className="aurx-citation-meta-label">Repository</span>
                <code className="aurx-citation-meta-value">
                  {citation.repoFullName}
                  {citation.branch ? ` @ ${citation.branch}` : ''}
                </code>
              </div>
            ) : null}
            {citation.filePath ? (
              <div className="aurx-citation-meta-row">
                <span className="aurx-citation-meta-label">File</span>
                <code className="aurx-citation-meta-value">
                  {formatCitationLocation(citation)}
                </code>
              </div>
            ) : null}
            {citation.symbolName ? (
              <div className="aurx-citation-meta-row">
                <span className="aurx-citation-meta-label">Symbol</span>
                <code className="aurx-citation-meta-value">{citation.symbolName}</code>
              </div>
            ) : null}
            {citation.commitSha ? (
              <div className="aurx-citation-meta-row">
                <span className="aurx-citation-meta-label">Commit</span>
                <code className="aurx-citation-meta-value" title={citation.commitSha}>
                  {citation.commitSha.slice(0, 7)}
                </code>
              </div>
            ) : null}
            {citation.sourceProvider ? (
              <div className="aurx-citation-meta-row">
                <span className="aurx-citation-meta-label">Provider</span>
                <span className="aurx-citation-meta-value">{citation.sourceProvider}</span>
              </div>
            ) : null}
            {isSafeExternalUrl(citation.externalUrl) ? (
              <a
                href={isSafeExternalUrl(citation.externalUrl) ?? undefined}
                target="_blank"
                rel="noopener noreferrer"
                className="aurx-citation-link"
                data-testid="aurx-citation-external-link"
              >
                Open in source ↗
              </a>
            ) : null}
          </div>
        ) : null}
        <div
          className="aurx-markdown"
          style={{
            padding: '12px',
            borderRadius: 'var(--aurx-radius-sm)',
            background: 'var(--aurx-bg)',
            border: '1px solid var(--aurx-border-subtle)',
          }}
          dangerouslySetInnerHTML={{ __html: safeExcerpt }}
        />
      </div>
    </aside>
  );

  if (isModalOverlay) {
    return (
      <div
        className="aurx-drawer-backdrop"
        data-testid="aurx-citation-backdrop"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        {panel}
      </div>
    );
  }

  return panel;
}
