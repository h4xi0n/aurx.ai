import { redactSecrets, type ConfigValidationIssue } from '@aurx/core';

export interface AurxErrorCardProps {
  title?: string;
  issues?: ConfigValidationIssue[];
  errorMessage?: string;
}

/**
 * Isolated error card rendered when Aurx configuration is invalid or an
 * internal UI error occurs. Never crashes the host application and redacts secrets.
 */
export function AurxErrorCard({
  title = 'Aurx Configuration Error',
  issues,
  errorMessage,
}: AurxErrorCardProps) {
  return (
    <div className="aurx-root" data-testid="aurx-error-card">
      <div className="aurx-error-card" role="alert" aria-live="assertive">
        <h2 style={{ margin: '0 0 8px', fontSize: '1rem', fontWeight: 700 }}>{title}</h2>
        {errorMessage ? (
          <p style={{ margin: '0 0 8px' }}>{redactSecrets(errorMessage)}</p>
        ) : null}
        {issues && issues.length > 0 ? (
          <ul style={{ margin: 0, paddingLeft: '18px' }}>
            {issues.map((issue, idx) => (
              <li key={`${issue.path}-${idx}`}>
                {issue.path ? <strong>{issue.path}: </strong> : null}
                {redactSecrets(issue.message)}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
