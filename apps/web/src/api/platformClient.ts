/// <reference types="vite/client" />

export type OrgRole = 'owner' | 'admin' | 'engineer' | 'viewer';
export type PlanTier = 'developer' | 'team' | 'enterprise';
export type SourceVisibility = 'org' | 'project_members' | 'restricted';

export interface OrganizationDto {
  id: string;
  name: string;
  slug: string;
  planTier: PlanTier;
  createdAt: number;
  updatedAt: number;
}

export interface ProjectDto {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  description?: string;
  visibility: SourceVisibility;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
}

export interface SourceDto {
  id: string;
  organizationId: string;
  projectId: string;
  provider: string;
  name: string;
  status: string;
  config: Record<string, unknown>;
  visibility: SourceVisibility;
  lastSyncedAt?: number;
  lastSyncError?: string;
  hasCredential: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface SyncJobDto {
  id: string;
  organizationId: string;
  projectId: string;
  sourceId: string;
  trigger: string;
  status: string;
  stats: { added: number; updated: number; deleted: number; failed: number };
  attempts: number;
  errorMessage?: string;
  startedAt?: number;
  finishedAt?: number;
  createdAt: number;
}

export interface InsightsResponse {
  organizationId: string;
  summary: {
    projectCount: number;
    sourceCount: number;
    indexedDocs: number;
    indexedCodeFiles: number;
    recentSyncJobs: SyncJobDto[];
    failedSyncJobs: number;
  };
  apiEndpoints: Array<{
    id: string;
    fromSymbol?: string;
    edgeType: string;
    toTarget: string;
  }>;
  adrEdges: Array<{
    id: string;
    fromSymbol?: string;
    edgeType: string;
    toTarget: string;
  }>;
  symbols: Array<{
    symbolName?: string;
    symbolKind?: string;
    filePath?: string;
    startLine?: number;
    endLine?: number;
  }>;
}

export interface UsageResponse {
  meter: {
    organizationId: string;
    connectedRepos: number;
    indexedDocs: number;
    indexedCodeFiles: number;
    storageBytes: number;
    embeddingTokens: number;
    queryCount: number;
    activeUsers: number;
  };
  limits: {
    tier: PlanTier;
    maxConnectedRepos: number;
    maxIndexedDocs: number;
    maxStorageBytes: number;
    maxMonthlyQueries: number;
    maxMonthlyEmbeddingTokens: number;
    maxActiveUsers: number;
  };
}

export interface ApiKeyDto {
  id: string;
  name: string;
  keyPrefix: string;
  role: OrgRole;
  createdAt: number;
}

export interface AuditLogDto {
  id: string;
  organizationId: string;
  actorId: string;
  action: string;
  targetId?: string;
  createdAt: number;
}

const TOKEN_STORAGE_KEY = 'aurx_workspace_token';

export function getStoredWorkspaceToken(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.sessionStorage.getItem(TOKEN_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function setStoredWorkspaceToken(token: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (token.trim()) {
      window.sessionStorage.setItem(TOKEN_STORAGE_KEY, token.trim());
    } else {
      window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage restriction
  }
}

export class PlatformApiError extends Error {
  readonly status: number;
  readonly code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/**
 * Resolves the AURX.AI API base URL from `VITE_API_BASE_URL` (or an explicit override),
 * stripping trailing slashes and defaulting to `'/api/v1'`.
 */
export function resolveApiBaseUrl(rawBaseUrl?: string): string {
  const envBase = import.meta.env?.VITE_API_BASE_URL;
  const candidate = (rawBaseUrl ?? envBase ?? '').trim();
  if (!candidate) {
    return '/api/v1';
  }
  const normalized = candidate.replace(/\/+$/, '');
  return normalized || '/api/v1';
}

/** HTTP client for AURX.AI multi-tenant workspace endpoints (`/orgs`, `/projects`, `/sources`, `/insights`, `/usage`). */
export class PlatformApiClient {
  private readonly baseUrl: string;

  constructor(baseUrl = resolveApiBaseUrl()) {
    this.baseUrl = resolveApiBaseUrl(baseUrl);
  }

  private async request<T>(
    path: string,
    init: RequestInit = {},
    orgId?: string
  ): Promise<T> {
    const token = getStoredWorkspaceToken();
    const headers = new Headers(init.headers);
    if (!headers.has('Content-Type') && init.body) {
      headers.set('Content-Type', 'application/json');
    }
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    if (orgId) {
      headers.set('X-Aurx-Org-Id', orgId);
    }

    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers,
    });
    const text = await res.text();
    let data: Record<string, unknown> = {};
    if (text) {
      try {
        data = JSON.parse(text) as Record<string, unknown>;
      } catch {
        data = {};
      }
    }

    if (!res.ok) {
      const errObj = (data.error as { message?: string; code?: string } | undefined) ?? {};
      throw new PlatformApiError(
        res.status,
        errObj.message ?? (typeof data.message === 'string' ? data.message : `Request failed (${res.status})`),
        errObj.code
      );
    }

    return data as T;
  }

  listOrgs(): Promise<{ organizations: OrganizationDto[] }> {
    return this.request('/orgs');
  }

  listProjects(orgId?: string): Promise<{ projects: ProjectDto[] }> {
    return this.request('/projects', {}, orgId);
  }

  createProject(
    orgId: string,
    payload: { name: string; description?: string; visibility: SourceVisibility }
  ): Promise<{ project: ProjectDto }> {
    return this.request(
      '/projects',
      { method: 'POST', body: JSON.stringify(payload) },
      orgId
    );
  }

  deleteProject(orgId: string, projectId: string): Promise<{ deleted: boolean }> {
    return this.request(`/projects/${encodeURIComponent(projectId)}`, { method: 'DELETE' }, orgId);
  }

  listSources(orgId?: string, projectId?: string): Promise<{ sources: SourceDto[] }> {
    const qs = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
    return this.request(`/sources${qs}`, {}, orgId);
  }

  connectSource(
    orgId: string,
    payload: {
      projectId: string;
      provider: 'github' | 'google_drive';
      name: string;
      config: Record<string, unknown>;
      visibility?: SourceVisibility;
      credentials?: { accessToken: string; refreshToken?: string };
      triggerInitialSync?: boolean;
    }
  ): Promise<{ source: SourceDto; initialJob: SyncJobDto | null }> {
    return this.request(
      '/sources',
      { method: 'POST', body: JSON.stringify(payload) },
      orgId
    );
  }

  triggerSync(orgId: string, sourceId: string): Promise<{ job: SyncJobDto }> {
    return this.request(
      `/sources/${encodeURIComponent(sourceId)}/sync`,
      { method: 'POST' },
      orgId
    );
  }

  listSourceJobs(orgId: string, sourceId: string): Promise<{ jobs: SyncJobDto[] }> {
    return this.request(`/sources/${encodeURIComponent(sourceId)}/jobs`, {}, orgId);
  }

  listSourceDocuments(
    orgId: string,
    sourceId: string
  ): Promise<{ documents: Array<{ id: string; filename: string; externalPath?: string; lifecycleStatus?: string; chunkCount: number }> }> {
    return this.request(`/sources/${encodeURIComponent(sourceId)}/documents`, {}, orgId);
  }

  disconnectSource(orgId: string, sourceId: string): Promise<{ disconnected: boolean }> {
    return this.request(
      `/sources/${encodeURIComponent(sourceId)}`,
      { method: 'DELETE' },
      orgId
    );
  }

  getInsights(orgId?: string, projectId?: string): Promise<InsightsResponse> {
    const qs = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
    return this.request(`/insights${qs}`, {}, orgId);
  }

  getUsage(orgId?: string): Promise<UsageResponse> {
    return this.request('/usage', {}, orgId);
  }

  listApiKeys(orgId: string): Promise<{ apiKeys: ApiKeyDto[] }> {
    return this.request(`/orgs/${encodeURIComponent(orgId)}/api-keys`, {}, orgId);
  }

  createApiKey(
    orgId: string,
    payload: { name: string; role: OrgRole }
  ): Promise<{ apiKey: ApiKeyDto; secretKey: string }> {
    return this.request(
      `/orgs/${encodeURIComponent(orgId)}/api-keys`,
      { method: 'POST', body: JSON.stringify(payload) },
      orgId
    );
  }

  revokeApiKey(orgId: string, keyId: string): Promise<{ revoked: boolean }> {
    return this.request(
      `/orgs/${encodeURIComponent(orgId)}/api-keys/${encodeURIComponent(keyId)}`,
      { method: 'DELETE' },
      orgId
    );
  }

  listAuditLogs(orgId: string): Promise<{ auditLogs: AuditLogDto[] }> {
    return this.request(`/orgs/${encodeURIComponent(orgId)}/audit-logs`, {}, orgId);
  }
}
