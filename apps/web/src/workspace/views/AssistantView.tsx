import { useMemo, useState } from 'react';
import type { AurxApiClient, AurxConfig, ModelProvider } from '@aurx/core';
import { AurxChat } from '@aurx/react';
import { resolveApiBaseUrl, type ProjectDto, type SourceDto } from '../../api/platformClient.js';

/** Props for {@link AssistantView}. */
export interface AssistantViewProps {
  apiClient: AurxApiClient;
  apiBaseUrl?: string;
  modelProvider?: ModelProvider;
  backendOnline?: boolean | null;
  replayActive?: boolean;
  replayReason?: string | null;
  forceReplay?: boolean;
  onToggleForceReplay?: () => void;
  error?: string | null;
  onRetry?: () => void;
  theme: 'light' | 'dark';
  projects: ProjectDto[];
  sources: SourceDto[];
  selectedProjectId: string;
  onSelectProject: (projectId: string) => void;
}

const CAPABILITY_CHIPS = [
  { label: 'A · Explain Architecture', prompt: 'Explain the end-to-end architecture and key entry points in this codebase.' },
  { label: 'B · Find ADRs', prompt: 'What architectural decision records exist for our storage and sync pipeline? Mark undocumented areas clearly.' },
  { label: 'C · API Contracts', prompt: 'List the /api/v1 endpoints, their auth requirements, and request/response schemas.' },
  { label: 'D · Debug Error', prompt: 'Investigate what triggers QUOTA_EXCEEDED or RATE_LIMIT_EXCEEDED errors and how retries work.' },
  { label: 'E · Impact Analysis', prompt: 'What modules and docs are impacted if we modify CitationSchema?' },
  { label: 'F · Onboarding', prompt: 'Give me a structured onboarding walkthrough of this repository.' },
  { label: 'G · Draft Runbook', prompt: 'Draft an engineering runbook for rotating AURX_ENCRYPTION_KEY and recovering sync jobs.' },
];

/** Workspace AI Assistant view pairing project scope, provider/replay controls, capability chips, and {@link AurxChat}. */
export function AssistantView({
  apiClient,
  apiBaseUrl,
  modelProvider = 'mock',
  backendOnline = null,
  replayActive = false,
  replayReason = null,
  forceReplay = false,
  onToggleForceReplay,
  error = null,
  onRetry,
  theme,
  projects,
  sources,
  selectedProjectId,
  onSelectProject,
}: AssistantViewProps) {
  const [promptSeed, setPromptSeed] = useState<string | undefined>(undefined);
  const isServerOffline = backendOnline === false;
  const isReplayOn = forceReplay || replayActive || isServerOffline;

  const knowledgeSources = useMemo(
    () =>
      sources.map((s) => ({
        id: s.id,
        title: s.name,
        type: 'url' as const,
        visibility: s.visibility === 'restricted' ? ('restricted' as const) : ('internal' as const),
      })),
    [sources]
  );

  const chatConfig = useMemo<AurxConfig>(
    () => ({
      agentName: 'AURX.AI Engineering Teammate',
      apiBaseUrl: resolveApiBaseUrl(apiBaseUrl),
      modelProvider,
      domainPreset: 'engineering',
      theme,
      knowledgeSources,
      welcomeMessage:
        'Ask about code symbols, APIs, ADRs, bug root causes, or impact analysis. Citations include repo, branch, file:line, and epistemic tier.',
      starterPrompts: CAPABILITY_CHIPS.slice(0, 3).map((c) => c.prompt),
    }),
    [apiBaseUrl, modelProvider, theme, knowledgeSources]
  );

  return (
    <div className="ws-assistant-layout" data-testid="ws-assistant-view">
      <div className="ws-assistant-toolbar">
        <div className="ws-filter-row">
          <label htmlFor="ws-assistant-project" className="ws-label">
            Project Scope
          </label>
          <select
            id="ws-assistant-project"
            className="ws-select"
            value={selectedProjectId}
            onChange={(e) => onSelectProject(e.target.value)}
          >
            <option value="">All Accessible Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.visibility})
              </option>
            ))}
          </select>
          {!isReplayOn && modelProvider !== 'mock' && (
            <span
              className="ws-badge"
              data-testid="ws-assistant-provider-badge"
              title={`Active model provider: ${modelProvider}`}
            >
              {modelProvider}
            </span>
          )}
          {isReplayOn && (
            <span
              className="ws-badge"
              data-testid="ws-assistant-replay-badge"
              title={
                replayReason ??
                (isServerOffline
                  ? 'Server offline — Demo Replay Mode active'
                  : 'Demo Replay Mode active')
              }
            >
              Replay
            </span>
          )}
          {onToggleForceReplay && (
            <button
              type="button"
              className="landing-btn"
              data-testid="ws-assistant-toggle-replay"
              aria-pressed={isReplayOn}
              aria-label={
                isServerOffline
                  ? 'Demo Replay On (server offline)'
                  : isReplayOn
                    ? 'Demo Replay On'
                    : 'Demo Replay Off'
              }
              disabled={isServerOffline}
              onClick={onToggleForceReplay}
              title={
                isServerOffline
                  ? 'Server offline — Demo Replay Mode is active'
                  : 'Toggle offline Demo Replay Mode'
              }
            >
              {isReplayOn ? 'Replay: On' : 'Replay: Off'}
            </button>
          )}
        </div>

        <div className="ws-capability-chips" aria-label="Engineering capability prompts">
          {CAPABILITY_CHIPS.map((chip) => (
            <button
              key={chip.label}
              type="button"
              className="ws-cap-chip"
              onClick={() =>
                // Toggle trailing space so clicking the same chip twice still re-triggers initialPrompt.
                setPromptSeed((prev) =>
                  prev === chip.prompt ? `${chip.prompt} ` : chip.prompt
                )
              }
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <div className="ws-error-banner" role="alert" data-testid="ws-assistant-error">
          <div>
            <strong>Workspace API offline:</strong> {error} (Project Scope and knowledge sources may be unavailable.)
          </div>
          {onRetry ? (
            <button type="button" className="landing-btn" onClick={onRetry}>
              Retry
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="ws-chat-frame">
        <AurxChat
          config={chatConfig}
          apiClient={apiClient}
          initialPrompt={promptSeed}
        />
      </div>
    </div>
  );
}
