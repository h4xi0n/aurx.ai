import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App.js';
import type { PlatformApiClient } from '../api/platformClient.js';
import { stripBasePath, withBasePath } from '../routing.js';

function createMockPlatformClient(overrides?: Partial<PlatformApiClient>): PlatformApiClient {
  return {
    listOrgs: vi.fn().mockResolvedValue({
      organizations: [
        {
          id: 'org_1',
          name: 'Acme Engineering',
          slug: 'acme',
          planTier: 'team',
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    }),
    listProjects: vi.fn().mockResolvedValue({
      projects: [
        {
          id: 'proj_1',
          organizationId: 'org_1',
          name: 'Core API',
          slug: 'core-api',
          visibility: 'org',
          createdBy: 'admin',
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    }),
    createProject: vi.fn().mockResolvedValue({ project: {} }),
    deleteProject: vi.fn().mockResolvedValue({ deleted: true }),
    listSources: vi.fn().mockResolvedValue({
      sources: [
        {
          id: 'src_1',
          organizationId: 'org_1',
          projectId: 'proj_1',
          provider: 'github',
          name: 'acme/platform-api',
          status: 'connected',
          config: { repo: 'acme/platform-api', branch: 'main' },
          visibility: 'org',
          hasCredential: true,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    }),
    connectSource: vi.fn().mockResolvedValue({ source: { id: 'src_2', name: 'new' }, initialJob: null }),
    triggerSync: vi.fn().mockResolvedValue({ job: { id: 'job_2' } }),
    listSourceJobs: vi.fn().mockResolvedValue({ jobs: [] }),
    listSourceDocuments: vi.fn().mockResolvedValue({ documents: [] }),
    disconnectSource: vi.fn().mockResolvedValue({ disconnected: true }),
    getInsights: vi.fn().mockResolvedValue({
      organizationId: 'org_1',
      summary: {
        projectCount: 1,
        sourceCount: 1,
        indexedDocs: 12,
        indexedCodeFiles: 48,
        recentSyncJobs: [
          {
            id: 'job_1',
            organizationId: 'org_1',
            projectId: 'proj_1',
            sourceId: 'src_1',
            trigger: 'initial',
            status: 'completed',
            stats: { added: 60, updated: 0, deleted: 0, failed: 0 },
            attempts: 1,
            createdAt: 1,
          },
        ],
        failedSyncJobs: 0,
      },
      apiEndpoints: [
        { id: 'edge_1', fromSymbol: 'createChatRoutes', edgeType: 'calls_endpoint', toTarget: '/api/v1/chat/stream' },
      ],
      adrEdges: [
        { id: 'edge_2', fromSymbol: 'ADR-002', edgeType: 'supersedes', toTarget: 'ADR-001' },
      ],
      symbols: [
        { symbolName: 'hybridRetrieve', symbolKind: 'function', filePath: 'packages/core/src/rag/retriever.ts', startLine: 45 },
      ],
    }),
    getUsage: vi.fn().mockResolvedValue({
      meter: {
        organizationId: 'org_1',
        connectedRepos: 1,
        indexedDocs: 12,
        indexedCodeFiles: 48,
        storageBytes: 102400,
        embeddingTokens: 5000,
        queryCount: 19,
        activeUsers: 4,
      },
      limits: {
        tier: 'team',
        maxConnectedRepos: 25,
        maxIndexedDocs: 25000,
        maxStorageBytes: 5368709120,
        maxMonthlyQueries: 100000,
        maxMonthlyEmbeddingTokens: 25000000,
        maxActiveUsers: 50,
      },
    }),
    listApiKeys: vi.fn().mockResolvedValue({ apiKeys: [] }),
    createApiKey: vi.fn().mockResolvedValue({
      apiKey: { id: 'key_1', name: 'CI', keyPrefix: 'aurx_live_1234', role: 'engineer', createdAt: 1 },
      secretKey: 'aurx_live_123456',
    }),
    revokeApiKey: vi.fn().mockResolvedValue({ revoked: true }),
    listAuditLogs: vi.fn().mockResolvedValue({
      auditLogs: [{ id: 'aud_1', organizationId: 'org_1', actorId: 'admin', action: 'source.connect', targetId: 'src_1', createdAt: 1 }],
    }),
    ...overrides,
  } as unknown as PlatformApiClient;
}

describe('EIP-01 Dual-Surface Landing & /app/* Workspace', () => {
  beforeEach(() => {
    window.history.pushState({}, '', '/');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Offline')));
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockImplementation(() => ({
        matches: false,
        media: '',
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }))
    );
  });

  it('renders Engineering Intelligence hero, Capabilities A-G, and Pricing tiers on /', () => {
    render(<App />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Your AI Engineering Teammate That Knows Your Entire Codebase.'
    );
    expect(screen.getByTestId('capabilities-ag-section')).toBeInTheDocument();
    expect(screen.getByTestId('pricing-section')).toHaveTextContent('Developer');
    expect(screen.getByTestId('pricing-section')).toHaveTextContent('Team');
    expect(screen.getByTestId('pricing-section')).toHaveTextContent('Enterprise');
  });

  it('navigates from / to /app and renders persisted telemetry across all 7 workspace views', async () => {
    const user = userEvent.setup();
    const mockClient = createMockPlatformClient();
    render(<App platformClient={mockClient} />);

    await user.click(screen.getByTestId('hero-workspace-btn'));
    expect(screen.getByTestId('aurx-workspace-root')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByTestId('ws-dashboard-view')).toHaveTextContent('48');
    });

    await user.click(screen.getByTestId('ws-nav-assistant'));
    expect(screen.getByTestId('ws-assistant-view')).toBeInTheDocument();
    expect(screen.getByTestId('aurx-chat-root')).toBeInTheDocument();

    await user.click(screen.getByTestId('ws-nav-sources'));
    expect(screen.getByTestId('ws-sources-view')).toHaveTextContent('acme/platform-api');

    await user.click(screen.getByTestId('ws-nav-projects'));
    expect(screen.getByTestId('ws-projects-view')).toHaveTextContent('Core API');

    await user.click(screen.getByTestId('ws-nav-insights'));
    expect(screen.getByTestId('ws-insights-view')).toHaveTextContent('/api/v1/chat/stream');
    expect(screen.getByTestId('ws-insights-view')).toHaveTextContent('hybridRetrieve');

    await user.click(screen.getByTestId('ws-nav-sync'));
    expect(screen.getByTestId('ws-sync-view')).toHaveTextContent('completed');

    await user.click(screen.getByTestId('ws-nav-settings'));
    expect(screen.getByTestId('ws-settings-view')).toHaveTextContent('19 / 100000');
  });

  it('renders empty state with Connect CTA when sourceCount is 0 and error banner when API fails', async () => {
    const emptyClient = createMockPlatformClient({
      listSources: vi.fn().mockResolvedValue({ sources: [] }),
      getInsights: vi.fn().mockResolvedValue({
        organizationId: 'org_1',
        summary: {
          projectCount: 1,
          sourceCount: 0,
          indexedDocs: 0,
          indexedCodeFiles: 0,
          recentSyncJobs: [],
          failedSyncJobs: 0,
        },
        apiEndpoints: [],
        adrEdges: [],
        symbols: [],
      }),
    });

    const { unmount } = render(<App initialPath="/app" platformClient={emptyClient} />);
    await waitFor(() => {
      expect(screen.getByTestId('ws-dashboard-empty')).toBeInTheDocument();
    });
    unmount();

    const failingClient = createMockPlatformClient({
      listOrgs: vi.fn().mockRejectedValue(new Error('Server offline')),
    });
    render(<App initialPath="/app" platformClient={failingClient} />);
    await waitFor(() => {
      expect(screen.getByTestId('ws-dashboard-error')).toHaveTextContent('Server offline');
    });
  });

  it('normalizes subpath routing under /kairo-chat-agent/ and preserves base path on navigate', async () => {
    expect(stripBasePath('/kairo-chat-agent/', '/kairo-chat-agent/')).toBe('/');
    expect(stripBasePath('/kairo-chat-agent', '/kairo-chat-agent/')).toBe('/');
    expect(stripBasePath('/kairo-chat-agent/app', '/kairo-chat-agent/')).toBe('/app');
    expect(stripBasePath('/kairo-chat-agent/app/sources', '/kairo-chat-agent/')).toBe('/app/sources');
    expect(withBasePath('/', '/kairo-chat-agent/')).toBe('/kairo-chat-agent/');
    expect(withBasePath('/app', '/kairo-chat-agent/')).toBe('/kairo-chat-agent/app');
    expect(withBasePath('/app/sources', '/kairo-chat-agent/')).toBe('/kairo-chat-agent/app/sources');

    vi.stubEnv('BASE_URL', '/kairo-chat-agent/');
    try {
      const user = userEvent.setup();
      const mockClient = createMockPlatformClient();
      window.history.pushState({}, '', '/kairo-chat-agent/');
      render(<App platformClient={mockClient} />);

      expect(screen.getByTestId('aurx-landing-root')).toBeInTheDocument();
      expect(screen.getByTestId('hero-workspace-btn')).toHaveAttribute(
        'href',
        '/kairo-chat-agent/app'
      );

      await user.click(screen.getByTestId('hero-workspace-btn'));
      expect(screen.getByTestId('aurx-workspace-root')).toBeInTheDocument();
      expect(window.location.pathname).toBe('/kairo-chat-agent/app');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('(#8) wires active server provider (nvidia-nim) from /api/v1/health into /app/assistant', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/health')) {
        return new Response(
          JSON.stringify({ ok: true, provider: 'nvidia-nim', indexedDocs: 9, indexedChunks: 27 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.endsWith('/chat/stream')) {
        const body = [
          'event: token\ndata: {"delta":"Hello from NIM"}\n\n',
          'event: done\ndata: {"finishReason":"stop"}\n\n',
        ].join('');
        return new Response(body, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const user = userEvent.setup();
    const mockClient = createMockPlatformClient();
    render(<App initialPath="/app/assistant" platformClient={mockClient} />);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/health',
        expect.anything()
      );
    });

    const input = await screen.findByLabelText('Message input');
    await user.type(input, 'Explain NVIDIA NIM{Enter}');

    await waitFor(() => {
      const streamCall = fetchMock.mock.calls.find(([u]) => String(u).endsWith('/chat/stream'));
      expect(streamCall).toBeDefined();
      const payload = JSON.parse(String(streamCall?.[1]?.body ?? '{}')) as { provider?: string };
      expect(payload.provider).toBe('nvidia-nim');
    });

    expect(screen.getByTestId('ws-assistant-provider-badge')).toHaveTextContent('nvidia-nim');
    expect(screen.getByTestId('ws-assistant-toggle-replay')).toHaveTextContent('Replay: Off');
  });

  it('shows Replay status and offline notice in /app/assistant, and re-seeds repeated capability chip clicks', async () => {
    const user = userEvent.setup();
    const failingClient = createMockPlatformClient({
      listOrgs: vi.fn().mockRejectedValue(new Error('Workspace server offline')),
    });
    render(<App initialPath="/app/assistant" platformClient={failingClient} />);

    await waitFor(() => {
      expect(screen.getByTestId('ws-assistant-error')).toHaveTextContent('Workspace server offline');
    });

    expect(screen.getByTestId('ws-assistant-replay-badge')).toHaveTextContent('Replay');
    const replayToggle = screen.getByTestId('ws-assistant-toggle-replay');
    expect(replayToggle).toHaveTextContent('Replay: On');
    expect(replayToggle).toBeDisabled();

    const debugChip = screen.getByRole('button', { name: 'D · Debug Error' });
    const input = screen.getByLabelText('Message input');
    await user.click(debugChip);
    expect(input).toHaveValue(
      'Investigate what triggers QUOTA_EXCEEDED or RATE_LIMIT_EXCEEDED errors and how retries work.'
    );

    await user.clear(input);
    expect(input).toHaveValue('');

    await user.click(debugChip);
    expect(String((input as HTMLTextAreaElement).value).trim()).toBe(
      'Investigate what triggers QUOTA_EXCEEDED or RATE_LIMIT_EXCEEDED errors and how retries work.'
    );
  });
});
