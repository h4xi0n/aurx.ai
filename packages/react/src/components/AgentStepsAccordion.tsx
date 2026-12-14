import { useEffect, useState } from 'react';
import type { AgentStep, MessageStatus } from '@aurx/core';

export interface AgentStepsAccordionProps {
  steps: AgentStep[];
  messageStatus: MessageStatus;
}

/**
 * Displays live agentic steps during streaming and collapses to
 * "Thought & Sources" once the assistant response is complete.
 */
export function AgentStepsAccordion({
  steps,
  messageStatus,
}: AgentStepsAccordionProps) {
  const [isExpanded, setIsExpanded] = useState(messageStatus === 'streaming');

  useEffect(() => {
    if (messageStatus === 'streaming') {
      setIsExpanded(true);
    } else if (messageStatus === 'complete') {
      setIsExpanded(false);
    }
  }, [messageStatus]);

  if (steps.length === 0) return null;

  const summaryLabel =
    messageStatus === 'streaming'
      ? `Thinking (${steps[steps.length - 1]?.label ?? 'Working...'})`
      : 'Thought & Sources';

  return (
    <div className="aurx-steps">
      <button
        type="button"
        className="aurx-btn aurx-steps-toggle aurx-touch-target"
        aria-expanded={isExpanded}
        onClick={() => setIsExpanded((prev) => !prev)}
      >
        <span>{summaryLabel}</span>
        <span aria-hidden="true">{isExpanded ? '▾' : '▸'}</span>
      </button>
      {isExpanded ? (
        <ul className="aurx-steps-list">
          {steps.map((step) => (
            <li key={step.id} data-step-status={step.status}>
              <strong>{step.label}</strong>
              {step.detail ? ` — ${step.detail}` : ''} ({step.status})
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
