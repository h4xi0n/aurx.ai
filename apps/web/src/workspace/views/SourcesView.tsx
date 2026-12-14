import { useState, type FormEvent } from 'react';
import type {
  PlatformApiClient,
  ProjectDto,
  SourceDto,
} from '../../api/platformClient.js';

export interface SourcesViewProps {
  client: PlatformApiClient;
  orgId: string;
  projects: ProjectDto[];
  sources: SourceDto[];
  onRefresh: () => void;
}

export function SourcesView({
  client,
  orgId,
  projects,
  sources,
  onRefresh,
}: SourcesViewProps) {
  const [provider, setProvider] = useState<'github' | 'google_drive'>('github');
  const [projectId, setProjectId] = useState<string>(projects[0]?.id ?? 'default');
  const [name, setName] = useState<string>('');
  const [repo, setRepo] = useState<string>('');
  const [branch, setBranch] = useState<string>('main');
  const [folderId, setFolderId] = useState<string>('');
  const [accessToken, setAccessToken] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busySourceId, setBusySourceId] = useState<string | null>(null);

  const handleConnect = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setFeedback(null);
    try {
      const config =
        provider === 'github'
          ? { repo: repo.trim(), branch: branch.trim() || 'main' }
          : { folderId: folderId.trim() };
      const res = await client.connectSource(orgId, {
        projectId: projectId || 'default',
        provider,
        name: name.trim() || (provider === 'github' ? repo.trim() : `Drive ${folderId.trim()}`),
        config,
        credentials: accessToken.trim()
          ? { accessToken: accessToken.trim() }
          : undefined,
        triggerInitialSync: true,
      });
      setFeedback(`Connected ${res.source.name}.`);
      setName('');
      setRepo('');
      setFolderId('');
      setAccessToken('');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to connect source.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSync = async (sourceId: string) => {
    setBusySourceId(sourceId);
    setError(null);
    try {
      await client.triggerSync(orgId, sourceId);
      setFeedback('Incremental sync job enqueued.');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to enqueue sync.');
    } finally {
      setBusySourceId(null);
    }
  };

  const handleDisconnect = async (sourceId: string) => {
    setBusySourceId(sourceId);
    setError(null);
    try {
      await client.disconnectSource(orgId, sourceId);
      setFeedback('Source disconnected and indexed documents purged.');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to disconnect source.');
    } finally {
      setBusySourceId(null);
    }
  };

  return (
    <div className="ws-stack" data-testid="ws-sources-view">
      {error ? (
        <div className="ws-error-banner" role="alert">
          <span>{error}</span>
        </div>
      ) : null}
      {feedback ? (
        <div className="ws-success-banner" role="status">
          <span>{feedback}</span>
        </div>
      ) : null}

      <section className="ws-panel">
        <div className="ws-panel-header">
          <h3>Connect Knowledge Source</h3>
          <div className="ws-row-actions">
            <button
              type="button"
              className={`landing-btn ${provider === 'github' ? 'landing-btn--primary' : ''}`}
              onClick={() => setProvider('github')}
            >
              GitHub Repository
            </button>
            <button
              type="button"
              className={`landing-btn ${provider === 'google_drive' ? 'landing-btn--primary' : ''}`}
              onClick={() => setProvider('google_drive')}
            >
              Google Drive Folder
            </button>
          </div>
        </div>

        <form className="ws-form-grid" onSubmit={(e) => void handleConnect(e)}>
          <div className="ws-field">
            <label htmlFor="ws-src-project" className="ws-label">Project</label>
            <select
              id="ws-src-project"
              className="ws-select"
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
            >
              {projects.length === 0 ? (
                <option value="default">default</option>
              ) : (
                projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="ws-field">
            <label htmlFor="ws-src-name" className="ws-label">Display Name</label>
            <input
              id="ws-src-name"
              className="ws-input"
              placeholder={provider === 'github' ? 'e.g. Core API Repo' : 'e.g. Architecture ADRs'}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          {provider === 'github' ? (
            <>
              <div className="ws-field">
                <label htmlFor="ws-src-repo" className="ws-label">Repository (owner/repo)</label>
                <input
                  id="ws-src-repo"
                  className="ws-input"
                  placeholder="acme/platform-api"
                  value={repo}
                  onChange={(e) => setRepo(e.target.value)}
                  required
                />
              </div>
              <div className="ws-field">
                <label htmlFor="ws-src-branch" className="ws-label">Branch</label>
                <input
                  id="ws-src-branch"
                  className="ws-input"
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                />
              </div>
            </>
          ) : (
            <div className="ws-field">
              <label htmlFor="ws-src-folder" className="ws-label">Google Drive Folder ID</label>
              <input
                id="ws-src-folder"
                className="ws-input"
                placeholder="1A2B3C4D5E..."
                value={folderId}
                onChange={(e) => setFolderId(e.target.value)}
                required
              />
            </div>
          )}

          <div className="ws-field">
            <label htmlFor="ws-src-token" className="ws-label">
              {provider === 'github' ? 'GitHub PAT (optional for public repos)' : 'Google OAuth Access Token'}
            </label>
            <input
              id="ws-src-token"
              type="password"
              className="ws-input"
              placeholder="Encrypted at rest via AES-256-GCM"
              value={accessToken}
              onChange={(e) => setAccessToken(e.target.value)}
            />
          </div>

          <div className="ws-form-actions">
            <button
              type="submit"
              className="landing-btn landing-btn--primary"
              disabled={submitting}
            >
              {submitting ? 'Connecting...' : 'Connect & Sync'}
            </button>
          </div>
        </form>
      </section>

      <section className="ws-panel">
        <div className="ws-panel-header">
          <h3>Connected Sources ({sources.length})</h3>
        </div>
        {sources.length === 0 ? (
          <p className="ws-muted" data-testid="ws-sources-empty">
            No sources connected yet. Use the form above to connect a GitHub repository or Google Drive folder.
          </p>
        ) : (
          <div className="ws-list">
            {sources.map((src) => (
              <article key={src.id} className="ws-list-item">
                <div>
                  <strong>{src.name}</strong>
                  <div className="ws-muted">
                    {src.provider} · status: <code>{src.status}</code> · visibility: {src.visibility}
                  </div>
                </div>
                <div className="ws-row-actions">
                  <button
                    type="button"
                    className="landing-btn"
                    disabled={busySourceId === src.id}
                    onClick={() => void handleSync(src.id)}
                  >
                    Sync Now
                  </button>
                  <button
                    type="button"
                    className="landing-btn"
                    disabled={busySourceId === src.id}
                    onClick={() => void handleDisconnect(src.id)}
                  >
                    Disconnect
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
