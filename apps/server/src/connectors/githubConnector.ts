import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import {
  ConnectorError,
  type ChangeBatch,
  type ConnectorConfig,
  type DecryptedCredential,
  type ExternalResourceMeta,
  type FetchedResource,
  type KnowledgeConnector,
  type ValidationResult,
} from '@aurx/core/adapters';
import { detectCodeLanguage } from '@aurx/core/rag';

const DEFAULT_IGNORED_PREFIXES = [
  'node_modules/',
  'dist/',
  'build/',
  '.git/',
  '.next/',
  'coverage/',
  'vendor/',
];

const DEFAULT_IGNORED_FILES = new Set([
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'poetry.lock',
  'cargo.lock',
]);

const BINARY_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.ico',
  '.svg',
  '.woff',
  '.woff2',
  '.ttf',
  '.eot',
  '.zip',
  '.tar',
  '.gz',
  '.exe',
  '.dll',
  '.so',
  '.dylib',
  '.bin',
  '.wasm',
]);

export function verifyGitHubWebhookSignature(
  payload: string | Buffer,
  signatureHeader: string | null | undefined,
  secret: string
): boolean {
  if (!signatureHeader || !secret) return false;
  if (!signatureHeader.startsWith('sha256=')) return false;
  const expected = `sha256=${createHmac('sha256', secret).update(payload).digest('hex')}`;
  const sigBuf = Buffer.from(signatureHeader, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length) return false;
  return timingSafeEqual(sigBuf, expBuf);
}

export function shouldIndexGitHubPath(path: string, config: ConnectorConfig): boolean {
  const normalized = path.replace(/^\/+/, '');
  const lower = normalized.toLowerCase();
  const baseName = lower.split('/').pop() ?? lower;

  if (DEFAULT_IGNORED_FILES.has(baseName)) return false;
  if (DEFAULT_IGNORED_PREFIXES.some((p) => lower.startsWith(p) || lower.includes(`/${p}`))) {
    return false;
  }
  const dotIdx = lower.lastIndexOf('.');
  if (dotIdx >= 0 && BINARY_EXTENSIONS.has(lower.slice(dotIdx))) {
    return false;
  }

  if (config.pathPrefix) {
    const prefix = config.pathPrefix.replace(/^\/+|\/+$/g, '');
    if (prefix && !normalized.startsWith(`${prefix}/`) && normalized !== prefix) {
      return false;
    }
  }

  if (Array.isArray(config.excludeGlobs)) {
    for (const pattern of config.excludeGlobs) {
      const clean = pattern.replace(/^\*\*\/|\*+$/g, '');
      if (clean && lower.includes(clean.toLowerCase())) return false;
    }
  }

  if (Array.isArray(config.includeGlobs) && config.includeGlobs.length > 0) {
    const matched = config.includeGlobs.some((pattern) => {
      const clean = pattern.replace(/^\*\*\/|\*/g, '');
      return clean ? lower.includes(clean.toLowerCase()) : true;
    });
    if (!matched) return false;
  }

  return true;
}

export interface GitHubConnectorOptions {
  fetchFn?: typeof fetch;
  apiBaseUrl?: string;
}

export class GitHubConnector implements KnowledgeConnector {
  readonly provider = 'github' as const;
  private readonly fetchFn: typeof fetch;
  private readonly apiBaseUrl: string;

  constructor(options: GitHubConnectorOptions = {}) {
    this.fetchFn = options.fetchFn ?? fetch;
    this.apiBaseUrl = (options.apiBaseUrl ?? 'https://api.github.com').replace(/\/+$/, '');
  }

  private buildHeaders(auth: DecryptedCredential | null): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'AURX-Engineering-Intelligence/1.0',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    if (auth?.accessToken) {
      headers.Authorization = `Bearer ${auth.accessToken}`;
    }
    return headers;
  }

  private async requestJson<T>(url: string, auth: DecryptedCredential | null): Promise<T> {
    const res = await this.fetchFn(url, { headers: this.buildHeaders(auth) });
    if (res.status === 429 || res.status === 403) {
      const resetHeader = res.headers.get('x-ratelimit-reset');
      const retryAfterMs = resetHeader
        ? Math.max(1000, Number(resetHeader) * 1000 - Date.now())
        : 60_000;
      const bodyText = await res.text().catch(() => '');
      if (res.status === 429 || bodyText.toLowerCase().includes('rate limit')) {
        throw new ConnectorError('RATE_LIMIT_EXCEEDED', 'GitHub API rate limit exceeded.', {
          retryable: true,
          retryAfterMs,
        });
      }
      throw new ConnectorError('FORBIDDEN', `GitHub API access denied (${res.status}).`, {
        retryable: false,
      });
    }
    if (res.status === 404) {
      throw new ConnectorError('NOT_FOUND', `GitHub resource not found: ${url}`, { retryable: false });
    }
    if (!res.ok) {
      throw new ConnectorError('UPSTREAM_ERROR', `GitHub API returned ${res.status}`, {
        retryable: res.status >= 500,
      });
    }
    return (await res.json()) as T;
  }

  private getRepoInfo(config: ConnectorConfig): { repoFullName: string; branch: string } {
    const repoFullName = String(config.repoFullName ?? '').trim();
    if (!repoFullName || !repoFullName.includes('/')) {
      throw new ConnectorError('INVALID_CONFIG', 'GitHub repoFullName (owner/repo) is required.');
    }
    const branch = String(config.branch ?? 'main').trim() || 'main';
    return { repoFullName, branch };
  }

  async validateConnection(
    auth: DecryptedCredential | null,
    config: ConnectorConfig
  ): Promise<ValidationResult> {
    try {
      const { repoFullName, branch } = this.getRepoInfo(config);
      const repo = await this.requestJson<{
        full_name: string;
        default_branch: string;
        private: boolean;
      }>(`${this.apiBaseUrl}/repos/${repoFullName}`, auth);

      return {
        valid: true,
        message: `Connected to ${repo.full_name} (branch: ${branch})`,
        details: {
          fullName: repo.full_name,
          defaultBranch: repo.default_branch,
          private: repo.private,
        },
      };
    } catch (err) {
      return {
        valid: false,
        message: err instanceof Error ? err.message : 'GitHub validation failed',
      };
    }
  }

  async *listResources(
    auth: DecryptedCredential | null,
    config: ConnectorConfig
  ): AsyncIterable<ExternalResourceMeta> {
    const { repoFullName, branch } = this.getRepoInfo(config);
    const branchData = await this.requestJson<{ commit: { sha: string } }>(
      `${this.apiBaseUrl}/repos/${repoFullName}/branches/${encodeURIComponent(branch)}`,
      auth
    );
    const headSha = branchData.commit.sha;

    const treeData = await this.requestJson<{
      tree: Array<{ path: string; type: string; sha: string; size?: number }>;
    }>(`${this.apiBaseUrl}/repos/${repoFullName}/git/trees/${headSha}?recursive=1`, auth);

    for (const item of treeData.tree) {
      if (item.type !== 'blob') continue;
      if (!shouldIndexGitHubPath(item.path, config)) continue;
      yield {
        externalId: item.path,
        externalPath: item.path,
        title: item.path.split('/').pop() ?? item.path,
        sizeBytes: item.size ?? 0,
        revision: headSha,
        contentHash: item.sha,
        externalUrl: `https://github.com/${repoFullName}/blob/${branch}/${item.path}`,
      };
    }
  }

  async fetchChanges(
    auth: DecryptedCredential | null,
    config: ConnectorConfig,
    cursor?: string
  ): Promise<ChangeBatch> {
    const { repoFullName, branch } = this.getRepoInfo(config);
    const branchData = await this.requestJson<{ commit: { sha: string } }>(
      `${this.apiBaseUrl}/repos/${repoFullName}/branches/${encodeURIComponent(branch)}`,
      auth
    );
    const headSha = branchData.commit.sha;

    if (!cursor) {
      const all: ExternalResourceMeta[] = [];
      for await (const res of this.listResources(auth, config)) {
        all.push(res);
      }
      return {
        addedOrModified: all,
        deletedExternalIds: [],
        nextCursor: headSha,
      };
    }

    if (cursor === headSha) {
      return { addedOrModified: [], deletedExternalIds: [], nextCursor: headSha };
    }

    const compare = await this.requestJson<{
      files?: Array<{ filename: string; status: string; sha?: string }>;
    }>(`${this.apiBaseUrl}/repos/${repoFullName}/compare/${cursor}...${headSha}`, auth);

    const addedOrModified: ExternalResourceMeta[] = [];
    const deletedExternalIds: string[] = [];

    for (const file of compare.files ?? []) {
      if (!shouldIndexGitHubPath(file.filename, config)) continue;
      if (file.status === 'removed') {
        deletedExternalIds.push(file.filename);
      } else {
        addedOrModified.push({
          externalId: file.filename,
          externalPath: file.filename,
          title: file.filename.split('/').pop() ?? file.filename,
          revision: headSha,
          contentHash: file.sha,
          externalUrl: `https://github.com/${repoFullName}/blob/${branch}/${file.filename}`,
        });
      }
    }

    return {
      addedOrModified,
      deletedExternalIds,
      nextCursor: headSha,
    };
  }

  async listActiveExternalIds(
    auth: DecryptedCredential | null,
    config: ConnectorConfig
  ): Promise<Set<string>> {
    const ids = new Set<string>();
    for await (const res of this.listResources(auth, config)) {
      ids.add(res.externalId);
    }
    return ids;
  }

  async fetchContent(
    auth: DecryptedCredential | null,
    config: ConnectorConfig,
    resource: ExternalResourceMeta
  ): Promise<FetchedResource> {
    const { repoFullName, branch } = this.getRepoInfo(config);
    const encodedPath = resource.externalPath
      .split('/')
      .map((s) => encodeURIComponent(s))
      .join('/');

    const data = await this.requestJson<{
      content?: string;
      encoding?: string;
      sha?: string;
      size?: number;
    }>(
      `${this.apiBaseUrl}/repos/${repoFullName}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`,
      auth
    );

    const rawText =
      data.encoding === 'base64' && data.content
        ? Buffer.from(data.content.replace(/\n/g, ''), 'base64').toString('utf8')
        : (data.content ?? '');

    const contentHash = createHash('sha256').update(rawText, 'utf8').digest('hex');

    return {
      meta: {
        ...resource,
        contentHash,
        sizeBytes: Buffer.byteLength(rawText, 'utf8'),
      },
      content: rawText,
      language: detectCodeLanguage(resource.externalPath),
      isBinary: false,
    };
  }
}
