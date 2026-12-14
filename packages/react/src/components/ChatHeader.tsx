import type { ThemeMode } from '@aurx/core';

export interface ChatHeaderProps {
  agentName: string;
  provider: string;
  theme: ThemeMode;
  sourcesCount: number;
  onToggleSidebar: () => void;
  onOpenSources: () => void;
  onCycleTheme: () => void;
}

export function ChatHeader({
  agentName,
  provider,
  theme,
  sourcesCount,
  onToggleSidebar,
  onOpenSources,
  onCycleTheme,
}: ChatHeaderProps) {
  return (
    <header className="aurx-header">
      <div className="aurx-header-title-group">
        <button
          type="button"
          className="aurx-btn aurx-btn--ghost aurx-touch-target"
          onClick={onToggleSidebar}
          aria-label="Toggle chat history"
        >
          ☰
        </button>
        <h2 className="aurx-header-title">{agentName}</h2>
        <span className="aurx-badge" aria-label={`Model provider ${provider}`}>
          {provider}
        </span>
      </div>

      <div className="aurx-header-actions">
        <button
          type="button"
          className="aurx-btn aurx-touch-target"
          onClick={onOpenSources}
          aria-label="Knowledge Sources"
        >
          Sources ({sourcesCount})
        </button>
        <button
          type="button"
          className="aurx-btn aurx-touch-target"
          onClick={onCycleTheme}
          aria-label={`Switch theme (current: ${theme})`}
        >
          Theme: {theme}
        </button>
      </div>
    </header>
  );
}
