import { withBasePath } from '../routing.js';

export interface NavbarProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onOpenChat: () => void;
  onNavigate?: (path: string) => void;
}

export function Navbar({ theme, onToggleTheme, onOpenChat, onNavigate }: NavbarProps) {
  return (
    <header className="landing-nav">
      <div className="landing-container landing-nav-inner">
        <a href="#top" className="landing-brand">
          <span className="landing-brand-mark" aria-hidden="true">
            A
          </span>
          <span>AURX.AI</span>
        </a>

        <nav className="landing-nav-links" aria-label="Primary navigation">
          <a href="#story" className="landing-nav-link">
            Architecture
          </a>
          <a href="#process" className="landing-nav-link">
            Pipeline
          </a>
          <a href="#capabilities" className="landing-nav-link">
            Capabilities
          </a>
          <a href="#pricing" className="landing-nav-link">
            Pricing
          </a>
          <a href="#quickstart" className="landing-nav-link">
            Quickstart
          </a>
          <a
            href={withBasePath('/app')}
            className="landing-btn"
            data-testid="navbar-open-workspace"
            onClick={(e) => {
              if (onNavigate) {
                e.preventDefault();
                onNavigate('/app');
              }
            }}
          >
            Workspace
          </a>
          <button
            type="button"
            className="landing-btn"
            onClick={onToggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            data-testid="landing-theme-toggle"
          >
            {theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
          </button>
          <button
            type="button"
            className="landing-btn landing-btn--primary"
            onClick={onOpenChat}
            data-testid="navbar-open-chat"
          >
            Open Chat
          </button>
        </nav>
      </div>
    </header>
  );
}
