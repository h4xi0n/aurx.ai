import { useMemo, useState } from 'react';
import type { InsightsResponse } from '../../api/platformClient.js';

export interface InsightsViewProps {
  insights: InsightsResponse | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}

export function InsightsView({
  insights,
  loading,
  error,
  onRetry,
}: InsightsViewProps) {
  const [filter, setFilter] = useState('');

  const filteredSymbols = useMemo(() => {
    const items = insights?.symbols ?? [];
    const q = filter.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (s) =>
        (s.symbolName ?? '').toLowerCase().includes(q) ||
        (s.filePath ?? '').toLowerCase().includes(q)
    );
  }, [insights, filter]);

  if (loading && !insights) {
    return <div className="ws-state-card" role="status">Loading engineering insights...</div>;
  }

  if (error && !insights) {
    return (
      <div className="ws-error-banner" role="alert">
        <span>{error}</span>
        <button type="button" className="landing-btn" onClick={onRetry}>
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="ws-stack" data-testid="ws-insights-view">
      <div className="ws-two-col">
        <section className="ws-panel">
          <div className="ws-panel-header">
            <h3>Indexed APIs &amp; Endpoints ({insights?.apiEndpoints.length ?? 0})</h3>
          </div>
          {!insights || insights.apiEndpoints.length === 0 ? (
            <p className="ws-muted" data-testid="ws-insights-no-apis">
              No API endpoint edges indexed yet. Connect a backend repository to extract route edges.
            </p>
          ) : (
            <div className="ws-list">
              {insights.apiEndpoints.map((edge) => (
                <div key={edge.id} className="ws-list-item">
                  <code>{edge.toTarget}</code>
                  <span className="ws-muted">{edge.fromSymbol ?? edge.edgeType}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="ws-panel">
          <div className="ws-panel-header">
            <h3>Decision Records &amp; ADRs ({insights?.adrEdges.length ?? 0})</h3>
          </div>
          {!insights || insights.adrEdges.length === 0 ? (
            <p className="ws-muted" data-testid="ws-insights-no-adrs">
              No ADR/decision edges indexed yet.
            </p>
          ) : (
            <div className="ws-list">
              {insights.adrEdges.map((edge) => (
                <div key={edge.id} className="ws-list-item">
                  <strong>{edge.toTarget}</strong>
                  <span className="ws-muted">{edge.edgeType}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="ws-panel">
        <div className="ws-panel-header">
          <h3>Symbol Explorer ({filteredSymbols.length})</h3>
          <input
            type="search"
            className="ws-input ws-input--compact"
            placeholder="Filter symbols or file paths..."
            aria-label="Filter indexed symbols"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </div>
        {filteredSymbols.length === 0 ? (
          <p className="ws-muted">No matching symbols indexed.</p>
        ) : (
          <div className="ws-table-wrap">
            <table className="ws-table">
              <thead>
                <tr>
                  <th>Symbol</th>
                  <th>Kind</th>
                  <th>Location</th>
                </tr>
              </thead>
              <tbody>
                {filteredSymbols.map((sym, idx) => (
                  <tr key={`${sym.symbolName ?? 'sym'}-${idx}`}>
                    <td><code>{sym.symbolName ?? 'anonymous'}</code></td>
                    <td>{sym.symbolKind ?? 'symbol'}</td>
                    <td>
                      <code>
                        {sym.filePath ?? 'unknown'}
                        {sym.startLine ? `:${sym.startLine}` : ''}
                      </code>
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
