import type { ConnectorProvider } from '../schema/platform.js';

export interface DecryptedCredential {
  credentialId: string;
  provider: ConnectorProvider;
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  metadata?: Record<string, string>;
}

export interface ConnectorConfig {
  repoFullName?: string;
  branch?: string;
  folderId?: string;
  pathPrefix?: string;
  includeGlobs?: string[];
  excludeGlobs?: string[];
  webhookSecret?: string;
  [key: string]: unknown;
}

export interface ValidationResult {
  valid: boolean;
  message?: string;
  details?: Record<string, unknown>;
}

export interface ExternalResourceMeta {
  externalId: string;
  externalPath: string;
  title: string;
  mimeType?: string;
  sizeBytes?: number;
  revision?: string;
  contentHash?: string;
  externalUrl?: string;
  updatedAt?: number;
  deleted?: boolean;
}

export interface FetchedResource {
  meta: ExternalResourceMeta;
  content: string | Uint8Array;
  language?: string;
  isBinary?: boolean;
}

export interface ChangeBatch {
  addedOrModified: ExternalResourceMeta[];
  deletedExternalIds: string[];
  nextCursor?: string;
}

export class ConnectorError extends Error {
  readonly code: string;
  readonly retryable: boolean;
  readonly retryAfterMs?: number;

  constructor(
    code: string,
    message: string,
    options?: { retryable?: boolean; retryAfterMs?: number }
  ) {
    super(message);
    this.name = 'ConnectorError';
    this.code = code;
    this.retryable = options?.retryable ?? false;
    this.retryAfterMs = options?.retryAfterMs;
  }
}

export interface KnowledgeConnector {
  readonly provider: ConnectorProvider;
  validateConnection(auth: DecryptedCredential | null, config: ConnectorConfig): Promise<ValidationResult>;
  /** Full Load: list all eligible resources matching branch/folder/include/exclude rules */
  listResources(auth: DecryptedCredential | null, config: ConnectorConfig): AsyncIterable<ExternalResourceMeta>;
  /** Poll: incremental delta since cursor (commit SHA, timestamp, or Drive pageToken) */
  fetchChanges(
    auth: DecryptedCredential | null,
    config: ConnectorConfig,
    cursor?: string
  ): Promise<ChangeBatch>;
  /** Slim Sweep: return all currently active externalIds for deterministic deletion pruning */
  listActiveExternalIds(auth: DecryptedCredential | null, config: ConnectorConfig): Promise<Set<string>>;
  /** Retrieve raw content + metadata for a specific resource */
  fetchContent(
    auth: DecryptedCredential | null,
    config: ConnectorConfig,
    resource: ExternalResourceMeta
  ): Promise<FetchedResource>;
  /** Cleanly revoke tokens / webhooks on disconnect */
  disconnect?(auth: DecryptedCredential | null, config: ConnectorConfig): Promise<void>;
}

export class ConnectorRegistry {
  private readonly connectors = new Map<ConnectorProvider, KnowledgeConnector>();

  register(connector: KnowledgeConnector): void {
    this.connectors.set(connector.provider, connector);
  }

  get(provider: ConnectorProvider): KnowledgeConnector {
    const connector = this.connectors.get(provider);
    if (!connector) {
      throw new ConnectorError(
        'CONNECTOR_NOT_IMPLEMENTED',
        `Connector provider '${provider}' is not implemented in this runtime.`
      );
    }
    return connector;
  }

  has(provider: ConnectorProvider): boolean {
    return this.connectors.has(provider);
  }

  listProviders(): ConnectorProvider[] {
    return Array.from(this.connectors.keys());
  }
}
