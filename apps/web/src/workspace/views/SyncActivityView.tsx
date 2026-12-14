import { useState } from 'react';
import type { PlatformApiClient, SyncJobDto } from '../../api/platformClient.js';

export interface SyncActivityViewProps {
  client: PlatformApiClient;
  orgId: string;
  jobs: SyncJobDto[];
  onRefresh: () => void;
}

export function SyncActivityView({
  client,
  orgId,
  jobs,
  onRefresh,
}: SyncActivityViewProps) {
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleRetrySync = async (job: SyncJobDto) => {
    setRetryingId(job.id);
    setError(null);
    try {
      await client.triggerSync(orgId, job.sourceId);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to retry sync.');
    } finally {
      setRetryingId(null);
    }
  };

  return (
    <div className="ws-stack" data-testid="ws-sync-view">
      {error ? (
        <div className="ws-error-banner" role="alert">
          <span>{error}</span>
        </div>
      ) : null}

      <section className="ws-panel">
        <div className="ws-panel-header">
          <h3>Sync Activity ({jobs.length})</h3>
          <button type="button" className="landing-btn" onClick={onRefresh}>
            Refresh
          </button>
        </div>

        {jobs.length === 0 ? (
          <p className="ws-muted" data-testid="ws-sync-empty">
            No sync jobs have run yet. Connect a source or trigger a manual sync.
          </p>
        ) : (
          <div className="ws-table-wrap">
            <table className="ws-table">
              <thead>
                <tr>
                  <th>Job ID</th>
                  <th>Source</th>
                  <th>Trigger</th>
                  <th>Status</th>
                  <th>Stats</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((job) => (
                  <tr key={job.id}>
                    <td><code>{job.id.slice(0, 14)}</code></td>
                    <td><code>{job.sourceId.slice(0, 14)}</code></td>
                    <td>{job.trigger}</td>
                    <td>
                      <span className={`ws-status-pill ws-status-pill--${job.status}`}>
                        {job.status}
                      </span>
                      {job.errorMessage ? (
                        <div className="ws-muted">{job.errorMessage}</div>
                      ) : null}
                    </td>
                    <td>
                      +{job.stats.added} / ~{job.stats.updated} / -{job.stats.deleted}
                      {job.stats.failed > 0 ? ` (${job.stats.failed} failed)` : ''}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="landing-btn"
                        disabled={retryingId === job.id}
                        onClick={() => void handleRetrySync(job)}
                      >
                        {retryingId === job.id ? 'Queuing...' : 'Retry'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
