import { useEffect, useState, type FormEvent } from 'react';
import {
  getStoredWorkspaceToken,
  setStoredWorkspaceToken,
  type ApiKeyDto,
  type AuditLogDto,
  type OrganizationDto,
  type OrgRole,
  type PlatformApiClient,
  type UsageResponse,
} from '../../api/platformClient.js';

export interface SettingsViewProps {
  client: PlatformApiClient;
  org: OrganizationDto | null;
  usage: UsageResponse | null;
  onRefresh: () => void;
}

export function SettingsView({
  client,
  org,
  usage,
  onRefresh,
}: SettingsViewProps) {
  const [tokenInput, setTokenInput] = useState<string>(() => getStoredWorkspaceToken());
  const [tokenSaved, setTokenSaved] = useState(false);

  const [apiKeys, setApiKeys] = useState<ApiKeyDto[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogDto[]>([]);
  const [keyName, setKeyName] = useState('');
  const [keyRole, setKeyRole] = useState<OrgRole>('engineer');
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const orgId = org?.id ?? 'default';

  useEffect(() => {
    let active = true;
    void Promise.all([
      client.listApiKeys(orgId).catch(() => ({ apiKeys: [] })),
      client.listAuditLogs(orgId).catch(() => ({ auditLogs: [] })),
    ]).then(([keysRes, logsRes]) => {
      if (!active) return;
      setApiKeys(keysRes.apiKeys);
      setAuditLogs(logsRes.auditLogs);
    });
    return () => {
      active = false;
    };
  }, [client, orgId]);

  const handleSaveToken = (e: FormEvent) => {
    e.preventDefault();
    setStoredWorkspaceToken(tokenInput);
    setTokenSaved(true);
    onRefresh();
    setTimeout(() => setTokenSaved(false), 2000);
  };

  const handleCreateKey = async (e: FormEvent) => {
    e.preventDefault();
    if (!keyName.trim()) return;
    setError(null);
    try {
      const res = await client.createApiKey(orgId, {
        name: keyName.trim(),
        role: keyRole,
      });
      setRevealedKey(res.secretKey);
      setApiKeys((prev) => [res.apiKey, ...prev]);
      setKeyName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create API key.');
    }
  };

  const handleRevokeKey = async (keyId: string) => {
    setError(null);
    try {
      await client.revokeApiKey(orgId, keyId);
      setApiKeys((prev) => prev.filter((k) => k.id !== keyId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke API key.');
    }
  };

  return (
    <div className="ws-stack" data-testid="ws-settings-view">
      {error ? (
        <div className="ws-error-banner" role="alert">
          <span>{error}</span>
        </div>
      ) : null}

      <section className="ws-panel">
        <div className="ws-panel-header">
          <h3>Workspace Authentication</h3>
        </div>
        <form className="ws-form-inline" onSubmit={handleSaveToken}>
          <label htmlFor="ws-auth-token" className="ws-sr-only">
            Bearer or API Key Token
          </label>
          <input
            id="ws-auth-token"
            type="password"
            className="ws-input"
            placeholder="Paste aurx_live_... API key or AURX_ADMIN_TOKEN"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
          />
          <button type="submit" className="landing-btn landing-btn--primary">
            {tokenSaved ? 'Saved' : 'Apply Token'}
          </button>
        </form>
      </section>

      <section className="ws-panel">
        <div className="ws-panel-header">
          <h3>Usage &amp; Plan Limits ({usage?.limits.tier ?? 'developer'})</h3>
        </div>
        {!usage ? (
          <p className="ws-muted">Usage meter unavailable.</p>
        ) : (
          <div className="ws-kpi-grid">
            <div className="ws-kpi-card">
              <span className="ws-kpi-label">Connected Repos</span>
              <strong className="ws-kpi-value">
                {usage.meter.connectedRepos} / {usage.limits.maxConnectedRepos}
              </strong>
            </div>
            <div className="ws-kpi-card">
              <span className="ws-kpi-label">Indexed Docs</span>
              <strong className="ws-kpi-value">
                {usage.meter.indexedDocs} / {usage.limits.maxIndexedDocs}
              </strong>
            </div>
            <div className="ws-kpi-card">
              <span className="ws-kpi-label">Indexed Code Files</span>
              <strong className="ws-kpi-value">
                {usage.meter.indexedCodeFiles}
              </strong>
            </div>
            <div className="ws-kpi-card">
              <span className="ws-kpi-label">Monthly Queries</span>
              <strong className="ws-kpi-value">
                {usage.meter.queryCount} / {usage.limits.maxMonthlyQueries}
              </strong>
            </div>
          </div>
        )}
      </section>

      <section className="ws-panel">
        <div className="ws-panel-header">
          <h3>Scoped API Keys</h3>
        </div>
        <form className="ws-form-grid" onSubmit={(e) => void handleCreateKey(e)}>
          <div className="ws-field">
            <label htmlFor="ws-key-name" className="ws-label">Key Name</label>
            <input
              id="ws-key-name"
              className="ws-input"
              placeholder="CI/CD Engineering Bot"
              value={keyName}
              onChange={(e) => setKeyName(e.target.value)}
              required
            />
          </div>
          <div className="ws-field">
            <label htmlFor="ws-key-role" className="ws-label">Role</label>
            <select
              id="ws-key-role"
              className="ws-select"
              value={keyRole}
              onChange={(e) => setKeyRole(e.target.value as OrgRole)}
            >
              <option value="engineer">engineer</option>
              <option value="viewer">viewer</option>
              <option value="admin">admin</option>
            </select>
          </div>
          <div className="ws-form-actions">
            <button type="submit" className="landing-btn landing-btn--primary">
              Generate API Key
            </button>
          </div>
        </form>

        {revealedKey ? (
          <div className="ws-success-banner" role="status">
            <span>
              Copy your new API key now (shown once): <code>{revealedKey}</code>
            </span>
          </div>
        ) : null}

        {apiKeys.length === 0 ? (
          <p className="ws-muted">No scoped API keys created.</p>
        ) : (
          <div className="ws-list">
            {apiKeys.map((k) => (
              <div key={k.id} className="ws-list-item">
                <div>
                  <strong>{k.name}</strong>
                  <div className="ws-muted">
                    <code>{k.keyPrefix}...</code> · role: {k.role}
                  </div>
                </div>
                <button
                  type="button"
                  className="landing-btn"
                  onClick={() => void handleRevokeKey(k.id)}
                >
                  Revoke
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="ws-panel">
        <div className="ws-panel-header">
          <h3>Security Audit Logs ({auditLogs.length})</h3>
        </div>
        {auditLogs.length === 0 ? (
          <p className="ws-muted">No audit events recorded yet.</p>
        ) : (
          <div className="ws-table-wrap">
            <table className="ws-table">
              <thead>
                <tr>
                  <th>Action</th>
                  <th>Actor</th>
                  <th>Target</th>
                </tr>
              </thead>
              <tbody>
                {auditLogs.slice(0, 20).map((log) => (
                  <tr key={log.id}>
                    <td><code>{log.action}</code></td>
                    <td>{log.actorId}</td>
                    <td><code>{log.targetId ?? '—'}</code></td>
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
