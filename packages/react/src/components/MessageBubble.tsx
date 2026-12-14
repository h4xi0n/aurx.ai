import { useMemo } from 'react';
import type { ChatMessage, Citation } from '@aurx/core';
import { formatEpistemicTierLabel } from '../utils/citations.js';
import { renderSafeMarkdownHtml } from '../utils/markdown.js';
import { AgentStepsAccordion } from './AgentStepsAccordion.js';

export interface MessageBubbleProps {
  message: ChatMessage;
  onOpenCitation: (citation: Citation) => void;
  onRetry?: () => void;
}

export function MessageBubble({
  message,
  onOpenCitation,
  onRetry,
}: MessageBubbleProps) {
  const safeHtml = useMemo(
    () => (message.role === 'assistant' ? renderSafeMarkdownHtml(message.content) : ''),
    [message.role, message.content]
  );

  if (message.role === 'user') {
    return (
      <article
        className="aurx-message aurx-message--user"
        aria-label="You"
        data-testid={`aurx-msg-${message.id}`}
        data-status={message.status}
      >
        <div className="aurx-bubble aurx-bubble--user">
          <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{message.content}</p>
          {message.status === 'queued' ? (
            <span
              className="aurx-badge"
              style={{ marginTop: '6px' }}
              aria-label="Queued offline"
            >
              Queued offline
            </span>
          ) : null}
        </div>
      </article>
    );
  }

  return (
    <article
      className="aurx-message aurx-message--assistant"
      aria-label="Assistant"
      data-testid={`aurx-msg-${message.id}`}
      data-status={message.status}
    >
      <div className="aurx-bubble aurx-bubble--assistant">
        {message.steps && message.steps.length > 0 ? (
          <AgentStepsAccordion
            steps={message.steps}
            messageStatus={message.status}
          />
        ) : null}

        <div
          className="aurx-markdown"
          data-status={message.status}
          dangerouslySetInnerHTML={{ __html: safeHtml }}
        />

        {message.citations && message.citations.length > 0 ? (
          <div className="aurx-citations-row" aria-label="Citations">
            {message.citations.map((citation) => {
              const lineSuffix =
                citation.startLine !== undefined
                  ? `:${citation.startLine}${
                      citation.endLine !== undefined &&
                      citation.endLine !== citation.startLine
                        ? `-${citation.endLine}`
                        : ''
                    }`
                  : '';
              const epistemicLabel = citation.epistemicTier
                ? formatEpistemicTierLabel(citation.epistemicTier)
                : null;

              return (
                <button
                  key={`${citation.documentId}-${citation.index}`}
                  type="button"
                  className="aurx-citation-chip aurx-touch-target"
                  onClick={() => onOpenCitation(citation)}
                  aria-label={`[${citation.index}] ${citation.title}`}
                >
                  <span>
                    [{citation.index}] {citation.title}
                  </span>
                  {lineSuffix ? (
                    <code className="aurx-citation-chip-loc">{lineSuffix}</code>
                  ) : null}
                  {epistemicLabel ? (
                    <span
                      className={`aurx-epistemic-dot aurx-epistemic-dot--${citation.epistemicTier}`}
                    >
                      {epistemicLabel}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        ) : null}

        {message.status === 'error' && message.errorMessage ? (
          <div className="aurx-inline-error" role="alert" style={{ marginTop: '10px' }}>
            <span>{message.errorMessage}</span>
            {onRetry ? (
              <button
                type="button"
                className="aurx-btn aurx-touch-target"
                onClick={onRetry}
              >
                Retry
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </article>
  );
}
