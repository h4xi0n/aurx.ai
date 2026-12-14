import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  QUICKSTART_SNIPPETS,
  getStoredQuickstartTab,
  setStoredQuickstartTab,
  type QuickstartPlatform,
} from '../data/snippets.js';

export interface QuickstartSectionProps {
  onCtaClick: (ctaId: string, frameworkTab: QuickstartPlatform) => void;
}

export function QuickstartSection({ onCtaClick }: QuickstartSectionProps) {
  const [activeTab, setActiveTab] = useState<QuickstartPlatform>(() =>
    getStoredQuickstartTab()
  );
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const codeRef = useRef<HTMLPreElement | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const activeSnippet =
    QUICKSTART_SNIPPETS.find((item) => item.id === activeTab) ??
    QUICKSTART_SNIPPETS[0];

  const handleSelectTab = (tabId: QuickstartPlatform, focusTab = false) => {
    setActiveTab(tabId);
    setStoredQuickstartTab(tabId);
    setCopyState('idle');
    if (focusTab) {
      tabRefs.current[tabId]?.focus();
    }
  };

  const handleTabKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number
  ) => {
    const count = QUICKSTART_SNIPPETS.length;
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIndex = (index + 1) % count;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + count) % count;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = count - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    handleSelectTab(QUICKSTART_SNIPPETS[nextIndex].id, true);
  };

  const selectCodeBlock = () => {
    if (
      typeof window === 'undefined' ||
      typeof document === 'undefined' ||
      !codeRef.current
    ) {
      return;
    }
    const selection = window.getSelection();
    if (!selection) return;
    const range = document.createRange();
    range.selectNodeContents(codeRef.current);
    selection.removeAllRanges();
    selection.addRange(range);
  };

  const handleCopySnippet = async () => {
    onCtaClick('quickstart_copy_snippet', activeTab);

    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);

    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
      setCopyState('failed');
      selectCodeBlock();
      copyTimerRef.current = setTimeout(() => setCopyState('idle'), 3000);
      return;
    }

    try {
      await navigator.clipboard.writeText(activeSnippet.code);
      setCopyState('copied');
      copyTimerRef.current = setTimeout(() => setCopyState('idle'), 2000);
    } catch {
      setCopyState('failed');
      selectCodeBlock();
      copyTimerRef.current = setTimeout(() => setCopyState('idle'), 3000);
    }
  };

  const copyLabel =
    copyState === 'copied'
      ? 'Copied'
      : copyState === 'failed'
        ? 'Copy failed — select manually'
        : 'Copy Snippet';

  const statusAnnouncement =
    copyState === 'copied'
      ? 'Snippet copied to clipboard'
      : copyState === 'failed'
        ? 'Copy failed — select manually'
        : '';

  return (
    <section id="quickstart" className="landing-section">
      <div className="landing-container">
        <div className="landing-section-header">
          <span className="landing-eyebrow">Quickstart SDK</span>
          <h2 className="landing-section-title">
            Drop AURX.AI into Desktop, Mobile, or any Web stack
          </h2>
          <p className="landing-section-desc">
            Choose your target runtime. Your selected platform tab is saved
            automatically across reloads.
          </p>
        </div>

        <div className="quickstart-card">
          <div
            className="quickstart-tabs"
            role="tablist"
            aria-label="SDK Platform Quickstart"
          >
            {QUICKSTART_SNIPPETS.map((snippet, index) => {
              const isSelected = activeTab === snippet.id;
              return (
                <button
                  key={snippet.id}
                  ref={(el) => {
                    tabRefs.current[snippet.id] = el;
                  }}
                  type="button"
                  role="tab"
                  id={`tab-${snippet.id}`}
                  aria-controls={`panel-${snippet.id}`}
                  aria-selected={isSelected}
                  tabIndex={isSelected ? 0 : -1}
                  className="landing-tab"
                  data-testid={`quickstart-tab-${snippet.id}`}
                  onClick={() => handleSelectTab(snippet.id)}
                  onKeyDown={(e) => handleTabKeyDown(e, index)}
                >
                  {snippet.label}
                </button>
              );
            })}
          </div>

          <div
            className="quickstart-body"
            role="tabpanel"
            id={`panel-${activeSnippet.id}`}
            aria-labelledby={`tab-${activeSnippet.id}`}
          >
            <div className="quickstart-install-row">
              <div>
                <strong>Install:</strong>{' '}
                <code>{activeSnippet.installCmd}</code>
              </div>
              <button
                type="button"
                className="landing-btn landing-btn--primary"
                onClick={() => void handleCopySnippet()}
                data-testid="quickstart-copy-btn"
              >
                {copyLabel}
              </button>
              <span className="landing-sr-only" role="status">
                {statusAnnouncement}
              </span>
            </div>

            <p className="landing-section-desc">{activeSnippet.notes}</p>

            <div className="quickstart-code-wrap">
              <pre
                ref={codeRef}
                data-testid="quickstart-code-block"
                tabIndex={0}
                aria-label={`${activeSnippet.label} code snippet`}
              >
                <code>{activeSnippet.code}</code>
              </pre>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
