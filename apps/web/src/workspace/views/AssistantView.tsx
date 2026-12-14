import { useMemo, useState } from 'react';
import type { AurxApiClient, AurxConfig } from '@aurx/core';
import { AurxChat } from '@aurx/react';
import type { ProjectDto, SourceDto } from '../../api/platformClient.js';

export interface AssistantViewProps {
  apiClient: AurxApiClient;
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

export function AssistantView({
  apiClient,
  theme,
  projects,
  sources,
  selectedProjectId,
  onSelectProject,
}: AssistantViewProps) {
  const [promptSeed, setPromptSeed] = useState<string | undefined>(undefined);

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
      apiBaseUrl: '/api/v1',
      modelProvider: 'mock',
      domainPreset: 'engineering',
      theme,
      knowledgeSources,
      welcomeMessage:
        'Ask about code symbols, APIs, ADRs, bug root causes, or impact analysis. Citations include repo, branch, file:line, and epistemic tier.',
      starterPrompts: CAPABILITY_CHIPS.slice(0, 3).map((c) => c.prompt),
    }),
    [theme, knowledgeSources]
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
        </div>

        <div className="ws-capability-chips" aria-label="Engineering capability prompts">
          {CAPABILITY_CHIPS.map((chip) => (
            <button
              key={chip.label}
              type="button"
              className="ws-cap-chip"
              onClick={() => setPromptSeed(chip.prompt)}
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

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
