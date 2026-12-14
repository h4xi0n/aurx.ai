import { createHash } from 'node:crypto';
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
import { PdfTextExtractor } from '../adapters/pdfExtractor.js';

const GOOGLE_DOC_MIME = 'application/vnd.google-apps.document';
const GOOGLE_SHEET_MIME = 'application/vnd.google-apps.spreadsheet';

export interface GoogleDriveConnectorOptions {
  fetchFn?: typeof fetch;
  apiBaseUrl?: string;
  oauthTokenUrl?: string;
  clientId?: string;
  clientSecret?: string;
}

export function extractDocxXmlText(rawXml: string): string {
  const paragraphs = rawXml.split(/<\/w:p>/i);
  return paragraphs
    .map((p) => {
      const runs = p.match(/<w:t[^>]*>([\s\S]*?)<\/w:t>/gi) ?? [];
      return runs.map((r) => r.replace(/<[^>]+>/g, '')).join('');
    })
    .filter((line) => line.trim().length > 0)
    .join('\n');
}

export class GoogleDriveConnector implements KnowledgeConnector {
  readonly provider = 'google_drive' as const;
  private readonly fetchFn: typeof fetch;
  private readonly apiBaseUrl: string;
  private readonly oauthTokenUrl: string;
  private readonly clientId?: string;
  private readonly clientSecret?: string;
  private readonly pdfExtractor = new PdfTextExtractor();

  constructor(options: GoogleDriveConnectorOptions = {}) {
    this.fetchFn = options.fetchFn ?? fetch;
    this.apiBaseUrl = (options.apiBaseUrl ?? 'https://www.googleapis.com/drive/v3').replace(/\/+$/, '');
    this.oauthTokenUrl = options.oauthTokenUrl ?? 'https://oauth2.googleapis.com/token';
    this.clientId = options.clientId ?? process.env.AURX_GOOGLE_CLIENT_ID;
    this.clientSecret = options.clientSecret ?? process.env.AURX_GOOGLE_CLIENT_SECRET;
  }

  async refreshAccessToken(refreshToken: string): Promise<{ accessToken: string; expiresAt: number }> {
    const body = new URLSearchParams({
      client_id: this.clientId ?? '',
      client_secret: this.clientSecret ?? '',
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    });
    const res = await this.fetchFn(this.oauthTokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    if (!res.ok) {
      throw new ConnectorError('AUTH_EXPIRED', 'Failed to refresh Google OAuth token.', {
        retryable: false,
      });
    }
    const data = (await res.json()) as { access_token: string; expires_in?: number };
    return {
      accessToken: data.access_token,
      expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
    };
  }

  private async ensureAccessToken(auth: DecryptedCredential | null): Promise<string> {
    if (!auth) {
      throw new ConnectorError('UNAUTHORIZED', 'Google Drive credential is required.');
    }
    if (auth.expiresAt && auth.expiresAt <= Date.now() + 60_000 && auth.refreshToken) {
      const refreshed = await this.refreshAccessToken(auth.refreshToken);
      auth.accessToken = refreshed.accessToken;
      auth.expiresAt = refreshed.expiresAt;
    }
    return auth.accessToken;
  }

  private async requestJson<T>(url: string, auth: DecryptedCredential | null): Promise<T> {
    const token = await this.ensureAccessToken(auth);
    const res = await this.fetchFn(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 429) {
      throw new ConnectorError('RATE_LIMIT_EXCEEDED', 'Google Drive API rate limit exceeded.', {
        retryable: true,
        retryAfterMs: 30_000,
      });
    }
    if (res.status === 401 || res.status === 403) {
      throw new ConnectorError('UNAUTHORIZED', `Google Drive auth/permission error (${res.status}).`, {
        retryable: false,
      });
    }
    if (!res.ok) {
      throw new ConnectorError('UPSTREAM_ERROR', `Google Drive API returned ${res.status}`, {
        retryable: res.status >= 500,
      });
    }
    return (await res.json()) as T;
  }

  async validateConnection(
    auth: DecryptedCredential | null,
    config: ConnectorConfig
  ): Promise<ValidationResult> {
    try {
      const folderId = String(config.folderId ?? 'root').trim() || 'root';
      const about = await this.requestJson<{ user?: { emailAddress?: string } }>(
        `${this.apiBaseUrl}/about?fields=user(emailAddress)`,
        auth
      );
      return {
        valid: true,
        message: `Connected to Google Drive (${about.user?.emailAddress ?? 'authenticated'}) folder ${folderId}`,
        details: { folderId, email: about.user?.emailAddress },
      };
    } catch (err) {
      return {
        valid: false,
        message: err instanceof Error ? err.message : 'Google Drive validation failed',
      };
    }
  }

  async *listResources(
    auth: DecryptedCredential | null,
    config: ConnectorConfig
  ): AsyncIterable<ExternalResourceMeta> {
    const folderId = String(config.folderId ?? 'root').trim() || 'root';
    let pageToken: string | undefined;

    do {
      const q = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
      const params = new URLSearchParams({
        q,
        fields: 'nextPageToken,files(id,name,mimeType,size,modifiedTime,webViewLink,md5Checksum)',
        pageSize: '100',
      });
      if (pageToken) params.set('pageToken', pageToken);

      const data = await this.requestJson<{
        nextPageToken?: string;
        files?: Array<{
          id: string;
          name: string;
          mimeType: string;
          size?: string;
          modifiedTime?: string;
          webViewLink?: string;
          md5Checksum?: string;
        }>;
      }>(`${this.apiBaseUrl}/files?${params.toString()}`, auth);

      for (const file of data.files ?? []) {
        yield {
          externalId: file.id,
          externalPath: `${folderId}/${file.name}`,
          title: file.name,
          mimeType: file.mimeType,
          sizeBytes: file.size ? Number(file.size) : 0,
          revision: file.modifiedTime,
          contentHash: file.md5Checksum,
          externalUrl: file.webViewLink,
        };
      }
      pageToken = data.nextPageToken;
    } while (pageToken);
  }

  async fetchChanges(
    auth: DecryptedCredential | null,
    config: ConnectorConfig,
    cursor?: string
  ): Promise<ChangeBatch> {
    const folderId = String(config.folderId ?? 'root').trim() || 'root';
    if (!cursor) {
      const start = await this.requestJson<{ startPageToken: string }>(
        `${this.apiBaseUrl}/changes/startPageToken`,
        auth
      );
      const all: ExternalResourceMeta[] = [];
      for await (const res of this.listResources(auth, config)) {
        all.push(res);
      }
      return {
        addedOrModified: all,
        deletedExternalIds: [],
        nextCursor: start.startPageToken,
      };
    }

    const addedOrModified: ExternalResourceMeta[] = [];
    const deletedExternalIds: string[] = [];
    let pageToken: string | undefined = cursor;
    let newStartPageToken: string | undefined;

    while (pageToken) {
      const searchParams = new URLSearchParams({
        pageToken,
        fields:
          'nextPageToken,newStartPageToken,changes(fileId,removed,file(id,name,mimeType,trashed,parents,size,modifiedTime,webViewLink,md5Checksum))',
      });
      type ChangesResponse = {
        nextPageToken?: string;
        newStartPageToken?: string;
        changes?: Array<{
          fileId: string;
          removed?: boolean;
          file?: {
            id: string;
            name: string;
            mimeType: string;
            trashed?: boolean;
            parents?: string[];
            size?: string;
            modifiedTime?: string;
            webViewLink?: string;
            md5Checksum?: string;
          };
        }>;
      };
      const data: ChangesResponse = await this.requestJson<ChangesResponse>(
        `${this.apiBaseUrl}/changes?${searchParams.toString()}`,
        auth
      );

      for (const ch of data.changes ?? []) {
        if (ch.removed || ch.file?.trashed) {
          deletedExternalIds.push(ch.fileId);
          continue;
        }
        if (ch.file) {
          if (folderId !== 'root' && ch.file.parents && !ch.file.parents.includes(folderId)) {
            continue;
          }
          addedOrModified.push({
            externalId: ch.file.id,
            externalPath: `${folderId}/${ch.file.name}`,
            title: ch.file.name,
            mimeType: ch.file.mimeType,
            sizeBytes: ch.file.size ? Number(ch.file.size) : 0,
            revision: ch.file.modifiedTime,
            contentHash: ch.file.md5Checksum,
            externalUrl: ch.file.webViewLink,
          });
        }
      }

      newStartPageToken = data.newStartPageToken ?? newStartPageToken;
      pageToken = data.nextPageToken;
    }

    return {
      addedOrModified,
      deletedExternalIds,
      nextCursor: newStartPageToken ?? cursor,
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
    _config: ConnectorConfig,
    resource: ExternalResourceMeta
  ): Promise<FetchedResource> {
    const token = await this.ensureAccessToken(auth);
    const mime = resource.mimeType ?? 'text/plain';

    let url = `${this.apiBaseUrl}/files/${encodeURIComponent(resource.externalId)}?alt=media`;
    if (mime === GOOGLE_DOC_MIME) {
      url = `${this.apiBaseUrl}/files/${encodeURIComponent(resource.externalId)}/export?mimeType=${encodeURIComponent('text/markdown')}`;
    } else if (mime === GOOGLE_SHEET_MIME) {
      url = `${this.apiBaseUrl}/files/${encodeURIComponent(resource.externalId)}/export?mimeType=${encodeURIComponent('text/csv')}`;
    }

    const res = await this.fetchFn(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      throw new ConnectorError('UPSTREAM_ERROR', `Failed to fetch Google Drive file (${res.status}).`, {
        retryable: res.status >= 500,
      });
    }

    let text: string;
    if (mime === 'application/pdf' || resource.title.toLowerCase().endsWith('.pdf')) {
      const buf = new Uint8Array(await res.arrayBuffer());
      text = await this.pdfExtractor.parse(resource.title, buf);
    } else if (
      mime.includes('wordprocessingml') ||
      resource.title.toLowerCase().endsWith('.docx')
    ) {
      const raw = await res.text();
      text = raw.includes('<w:t') ? extractDocxXmlText(raw) : raw;
    } else {
      text = await res.text();
    }

    const contentHash = createHash('sha256').update(text, 'utf8').digest('hex');
    return {
      meta: {
        ...resource,
        contentHash,
        sizeBytes: Buffer.byteLength(text, 'utf8'),
      },
      content: text,
      language: 'markdown',
      isBinary: false,
    };
  }
}
