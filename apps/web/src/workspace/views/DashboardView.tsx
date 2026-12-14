import type { InsightsResponse, SourceDto } from '../../api/platformClient.js';

export interface DashboardViewProps {
  insights: InsightsResponse | null;
  sources: SourceDto[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onNavigate: (path: string) => void;
}

export function DashboardView({
  insights,
  sources,
  loading,
  error,
  onRetry,
  onNavigate,
}: DashboardViewProps) {
  if (loading && !insights) {
    return (
      <div className="ws-state-card" role="status" data-testid="ws-dashboard-loading">
        Loading workspace telemetry from persisted storage...
      </div>
    );
  }

  if (error && !insights) {
    return (
      <div className="ws-error-banner" role="alert" data-testid="ws-dashboard-error">
        <div>
          <strong>Unable to load workspace metrics:</strong> {error}
        </div>
        <button type="button" className="landing-btn" onClick={onRetry}>
          Retry
        </button>
      </div>
    );
  }

  const summary = insights?.summary ?? {
    projectCount: 0,
    sourceCount: sources.length,
    indexedDocs: 0,
    indexedCodeFiles: 0,
    recentSyncJobs: [],
    failedSyncJobs: 0,
  };

  return (
    <div className="ws-stack" data-testid="ws-dashboard-view">
      <div className="ws-kpi-grid">
        <article className="ws-kpi-card">
          <span className="ws-kpi-label">Connected Sources</span>
          <strong className="ws-kpi-value">{summary.sourceCount}</strong>
        </article>
        <article className="ws-kpi-card">
          <span className="ws-kpi-label">Indexed Code Files</span>
          <strong className="ws-kpi-value">{summary.indexedCodeFiles}</strong>
        </article>
        <article className="ws-kpi-card">
          <span className="ws-kpi-label">Indexed Docs</span>
          <strong className="ws-kpi-value">{summary.indexedDocs}</strong>
        </article>
        <article className="ws-kpi-card">
          <span className="ws-kpi-label">Failed Sync Jobs</span>
          <strong className="ws-kpi-value">{summary.failedSyncJobs}</strong>
        </article>
      </div>

      {summary.sourceCount === 0 ? (
        <section className="ws-empty-card" data-testid="ws-dashboard-empty">
          <h3>No knowledge sources connected yet</h3>
          <p>
            Connect a GitHub repository or Google Drive folder to start indexing
            code symbols, APIs, and engineering decision records.
          </p>
          <div className="ws-row-actions">
            <button
              type="button"
              className="landing-btn landing-btn--primary"
              onClick={() => onNavigate('/app/sources')}
            >
              Connect Knowledge Source
            </button>
            <button
              type="button"
              className="landing-btn"
              onClick={() => onNavigate('/app/assistant')}
            >
              Open AI Assistant
            </button>
          </div>
        </section>
      ) : (
        <section className="ws-panel">
          <div className="ws-panel-header">
            <h3>Recent Sync Jobs</h3>
            <button
              type="button"
              className="landing-btn"
              onClick={() => onNavigate('/app/sync')}
            >
              View All Activity
            </button>
          </div>
          {summary.recentSyncJobs.length === 0 ? (
            <p className="ws-muted">No sync jobs recorded yet.</p>
          ) : (
            <div className="ws-table-wrap">
              <table className="ws-table">
                <thead>
                  <tr>
                    <th>Job</th>
                    <th>Trigger</th>
                    <th>Status</th>
                    <th>Changes</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.recentSyncJobs.map((job) => (
                    <tr key={job.id}>
                      <td><code>{job.id.slice(0, 14)}</code></td>
                      <td>{job.trigger}</td>
                      <td>
                        <span className={`ws-status-pill ws-status-pill--${job.status}`}>
                          {job.status}
                        </span>
                      </td>
                      <td>
                        +{job.stats.added} / ~{job.stats.updated} / -{job.stats.deleted}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
