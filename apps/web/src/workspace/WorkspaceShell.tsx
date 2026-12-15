import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AurxApiClient, ModelProvider, ThemeMode } from '@aurx/core';
import {
  PlatformApiClient,
  resolveApiBaseUrl,
  type InsightsResponse,
  type OrganizationDto,
  type ProjectDto,
  type SourceDto,
  type UsageResponse,
} from '../api/platformClient.js';
import { AssistantView } from './views/AssistantView.js';
import { DashboardView } from './views/DashboardView.js';
import { InsightsView } from './views/InsightsView.js';
import { ProjectsView } from './views/ProjectsView.js';
import { SettingsView } from './views/SettingsView.js';
import { SourcesView } from './views/SourcesView.js';
import { SyncActivityView } from './views/SyncActivityView.js';
import { withBasePath } from '../routing.js';

export type WorkspaceRoute =
  | 'dashboard'
  | 'assistant'
  | 'sources'
  | 'projects'
  | 'insights'
  | 'sync'
  | 'settings';

/** Props for {@link WorkspaceShell}. */
export interface WorkspaceShellProps {
  pathname: string;
  theme: Exclude<ThemeMode, 'system'>;
  apiClient: AurxApiClient;
  modelProvider?: ModelProvider;
  backendOnline?: boolean | null;
  replayActive?: boolean;
  replayReason?: string | null;
  forceReplay?: boolean;
  onToggleForceReplay?: () => void;
  platformClient?: PlatformApiClient;
  onToggleTheme: () => void;
  onNavigate: (path: string) => void;
}

const NAV_ITEMS: Array<{ id: WorkspaceRoute; path: string; label: string; short: string }> = [
  { id: 'dashboard', path: '/app', label: 'Dashboard', short: 'Dash' },
  { id: 'assistant', path: '/app/assistant', label: 'AI Assistant', short: 'Chat' },
  { id: 'sources', path: '/app/sources', label: 'Knowledge Sources', short: 'Sources' },
  { id: 'projects', path: '/app/projects', label: 'Projects', short: 'Proj' },
  { id: 'insights', path: '/app/insights', label: 'Engineering Insights', short: 'Insights' },
  { id: 'sync', path: '/app/sync', label: 'Sync Activity', short: 'Sync' },
  { id: 'settings', path: '/app/settings', label: 'Settings', short: 'Config' },
];

/** Maps a `/app/*` pathname to its active {@link WorkspaceRoute}, defaulting to `'dashboard'`. */
export function resolveWorkspaceRoute(pathname: string): WorkspaceRoute {
  const clean = pathname.replace(/\/+$/, '');
  if (clean === '/app/assistant') return 'assistant';
  if (clean === '/app/sources') return 'sources';
  if (clean === '/app/projects') return 'projects';
  if (clean === '/app/insights') return 'insights';
  if (clean === '/app/sync') return 'sync';
  if (clean === '/app/settings') return 'settings';
  return 'dashboard';
}

/** Authenticated `/app/*` workspace shell managing org/project context, navigation, and live/replay assistant state. */
export function WorkspaceShell({
  pathname,
  theme,
  apiClient,
  modelProvider = 'mock',
  backendOnline = null,
  replayActive = false,
  replayReason = null,
  forceReplay = false,
  onToggleForceReplay,
  platformClient: injectedPlatformClient,
  onToggleTheme,
  onNavigate,
}: WorkspaceShellProps) {
  const apiBaseUrl = resolveApiBaseUrl();
  const client = useMemo(
    () => injectedPlatformClient ?? new PlatformApiClient(apiBaseUrl),
    [injectedPlatformClient, apiBaseUrl]
  );

  const activeRoute = resolveWorkspaceRoute(pathname);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [orgs, setOrgs] = useState<OrganizationDto[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState<string>('default');
  const [projects, setProjects] = useState<ProjectDto[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [sources, setSources] = useState<SourceDto[]>([]);
  const [insights, setInsights] = useState<InsightsResponse | null>(null);
  const [usage, setUsage] = useState<UsageResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const loadWorkspaceData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const orgsRes = await client.listOrgs();
      setOrgs(orgsRes.organizations);
      const effectiveOrgId =
        orgsRes.organizations.find((o) => o.id === selectedOrgId)?.id ??
        orgsRes.organizations[0]?.id ??
        'default';
      setSelectedOrgId(effectiveOrgId);

      const [projRes, srcRes, insRes, usageRes] = await Promise.all([
        client.listProjects(effectiveOrgId),
        client.listSources(effectiveOrgId, selectedProjectId || undefined),
        client.getInsights(effectiveOrgId, selectedProjectId || undefined),
        client.getUsage(effectiveOrgId),
      ]);

      setProjects(projRes.projects);
      setSources(srcRes.sources);
      setInsights(insRes);
      setUsage(usageRes);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to reach AURX.AI server API.'
      );
    } finally {
      setLoading(false);
    }
  }, [client, selectedOrgId, selectedProjectId]);

  useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData]);

  const activeOrg = orgs.find((o) => o.id === selectedOrgId) ?? null;
  const activeNav = NAV_ITEMS.find((n) => n.id === activeRoute) ?? NAV_ITEMS[0];

  const handleSelectNav = (path: string) => {
    setMobileNavOpen(false);
    onNavigate(path);
  };

  return (
    <div
      className="ws-shell"
      data-theme={theme}
      data-testid="aurx-workspace-root"
    >
      <aside
        className={`ws-sidebar ${mobileNavOpen ? 'ws-sidebar--open' : ''}`}
        aria-label="Workspace navigation"
      >
        <div className="ws-sidebar-brand">
          <a
            href={withBasePath('/')}
            className="landing-brand"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
          >
            <span className="landing-brand-mark" aria-hidden="true">
              A
            </span>
            <span>AURX.AI</span>
          </a>
          <button
            type="button"
            className="landing-btn ws-mobile-only"
            aria-label="Close navigation menu"
            onClick={() => setMobileNavOpen(false)}
          >
            ✕
          </button>
        </div>

        <nav className="ws-nav-list">
          {NAV_ITEMS.map((item) => {
            const isCurrent = item.id === activeRoute;
            return (
              <a
                key={item.id}
                href={withBasePath(item.path)}
                className={`ws-nav-item ${isCurrent ? 'ws-nav-item--active' : ''}`}
                aria-current={isCurrent ? 'page' : undefined}
                data-testid={`ws-nav-${item.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  handleSelectNav(item.path);
                }}
              >
                <span className="ws-nav-label">{item.label}</span>
                <span className="ws-nav-short">{item.short}</span>
              </a>
            );
          })}
        </nav>

        <div className="ws-sidebar-footer">
          <a
            href={withBasePath('/')}
            className="landing-btn"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
          >
            ← Back to Site
          </a>
        </div>
      </aside>

      <div className="ws-main-column">
        <header className="ws-topbar">
          <div className="ws-topbar-left">
            <button
              type="button"
              className="landing-btn ws-mobile-only"
              aria-label="Open navigation menu"
              aria-expanded={mobileNavOpen}
              onClick={() => setMobileNavOpen((prev) => !prev)}
              data-testid="ws-mobile-menu-btn"
            >
              Menu
            </button>
            <h1 className="ws-page-title">{activeNav.label}</h1>
          </div>

          <div className="ws-topbar-right">
            {orgs.length > 0 ? (
              <select
                aria-label="Organization"
                className="ws-select ws-select--compact"
                value={selectedOrgId}
                onChange={(e) => setSelectedOrgId(e.target.value)}
              >
                {orgs.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            ) : null}
            <button
              type="button"
              className="landing-btn"
              onClick={onToggleTheme}
              data-testid="ws-theme-toggle"
            >
              {theme === 'dark' ? 'Light' : 'Dark'}
            </button>
          </div>
        </header>

        <main className="ws-content" id="workspace-main">
          {activeRoute === 'dashboard' ? (
            <DashboardView
              insights={insights}
              sources={sources}
              loading={loading}
              error={error}
              onRetry={() => void loadWorkspaceData()}
              onNavigate={onNavigate}
            />
          ) : null}

          {activeRoute === 'assistant' ? (
            <AssistantView
              apiClient={apiClient}
              apiBaseUrl={apiBaseUrl}
              modelProvider={modelProvider}
              backendOnline={backendOnline}
              replayActive={replayActive}
              replayReason={replayReason}
              forceReplay={forceReplay}
              onToggleForceReplay={onToggleForceReplay}
              error={error}
              onRetry={() => void loadWorkspaceData()}
              theme={theme}
              projects={projects}
              sources={sources}
              selectedProjectId={selectedProjectId}
              onSelectProject={setSelectedProjectId}
            />
          ) : null}

          {activeRoute === 'sources' ? (
            <SourcesView
              client={client}
              orgId={selectedOrgId}
              projects={projects}
              sources={sources}
              onRefresh={() => void loadWorkspaceData()}
            />
          ) : null}

          {activeRoute === 'projects' ? (
            <ProjectsView
              client={client}
              orgId={selectedOrgId}
              projects={projects}
              onRefresh={() => void loadWorkspaceData()}
            />
          ) : null}

          {activeRoute === 'insights' ? (
            <InsightsView
              insights={insights}
              loading={loading}
              error={error}
              onRetry={() => void loadWorkspaceData()}
            />
          ) : null}

          {activeRoute === 'sync' ? (
            <SyncActivityView
              client={client}
              orgId={selectedOrgId}
              jobs={insights?.summary.recentSyncJobs ?? []}
              onRefresh={() => void loadWorkspaceData()}
            />
          ) : null}

          {activeRoute === 'settings' ? (
            <SettingsView
              client={client}
              org={activeOrg}
              usage={usage}
              onRefresh={() => void loadWorkspaceData()}
            />
          ) : null}
        </main>
      </div>
    </div>
  );
}
