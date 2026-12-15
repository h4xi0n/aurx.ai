import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type {
  ConnectorRegistry,
  DocumentParserAdapter,
  PlatformStorageAdapter,
  VectorStoreAdapter,
} from '@aurx/core/adapters';
import { DEFAULT_TIMEOUT_MS, type DomainPreset, type PlanTier } from '@aurx/core/schema';
import { JsonVectorStoreAdapter } from './adapters/jsonVectorStore.js';
import {
  createProviderResolver,
  type ProviderResolver,
  type ServerEnvConfig,
} from './adapters/llmProviders.js';
import { PdfTextExtractor } from './adapters/pdfExtractor.js';
import { SqliteHybridStore } from './adapters/sqliteHybridStore.js';
import { createDefaultConnectorRegistry } from './connectors/registry.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { errorHandler } from './middleware/errorHandler.js';
import { createRateLimiter, type RateLimiterOptions } from './middleware/rateLimit.js';
import { createChatRoutes } from './routes/chat.js';
import { createDocumentRoutes } from './routes/documents.js';
import { createHealthRoutes } from './routes/health.js';
import { createInsightRoutes } from './routes/insights.js';
import { createOrgRoutes } from './routes/orgs.js';
import { createProjectRoutes } from './routes/projects.js';
import { createSourceRoutes } from './routes/sources.js';
import { createUsageRoutes } from './routes/usage.js';
import { createWebhookRoutes } from './routes/webhooks.js';
import { CredentialVault } from './security/credentialVault.js';
import { AuditLogService } from './services/auditLogService.js';
import { IngestionService } from './services/ingestionService.js';
import { RagAgentService } from './services/ragAgentService.js';
import { SyncOrchestrator } from './services/syncOrchestrator.js';
import { UsageMeterService } from './services/usageMeterService.js';

/** Dependency and environment overrides for {@link createApp}. */
export interface CreateAppOptions {
  vectorStore?: VectorStoreAdapter;
  platformStorage?: PlatformStorageAdapter;
  parser?: DocumentParserAdapter;
  providerResolver?: ProviderResolver;
  connectors?: ConnectorRegistry;
  vault?: CredentialVault;
  env?: ServerEnvConfig;
  rateLimit?: RateLimiterOptions;
  timeoutMs?: number;
}

/** Constructed Hono app instance along with its wired vector store and services. */
export interface AurxServerApp {
  app: Hono;
  vectorStore: VectorStoreAdapter;
  platformStorage: PlatformStorageAdapter;
  ingestionService: IngestionService;
  ragAgentService: RagAgentService;
  syncOrchestrator: SyncOrchestrator;
  usageMeter: UsageMeterService;
  auditLog: AuditLogService;
  vault: CredentialVault;
}

function isPlatformStorage(store: VectorStoreAdapter): store is PlatformStorageAdapter {
  return typeof (store as PlatformStorageAdapter).queryScoped === 'function';
}

function compileOriginMatcher(pattern: string): (origin: string) => boolean {
  if (!pattern.includes('*')) {
    return (origin) => origin === pattern;
  }
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]+');
  const regex = new RegExp(`^${escaped}$`);
  return (origin) => regex.test(origin);
}

function resolveCorsOrigin(
  rawOrigins: string | undefined
): string | string[] | ((origin: string) => string | undefined) {
  const trimmed = rawOrigins?.trim();
  if (!trimmed || trimmed === '*') {
    return '*';
  }
  const origins = trimmed
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  if (origins.length === 0) {
    return '*';
  }
  if (!origins.some((origin) => origin.includes('*'))) {
    return origins;
  }
  const matchers = origins.map(compileOriginMatcher);
  return (origin) => (matchers.some((matches) => matches(origin)) ? origin : undefined);
}

function resolveDomainPreset(raw?: string): DomainPreset {
  if (raw === 'healthcare') return 'healthcare';
  if (raw === 'general') return 'general';
  return 'engineering';
}

/**
 * Creates the AURX.AI Hono API server with CORS (`/api/*`), multi-tenant RBAC auth (`/api/v1/*`),
 * chat rate limiting (`/api/v1/chat/*`), and engineering intelligence / RAG routes.
 * Defaults `domainPreset` to `'engineering'` unless `AURX_DOMAIN_PRESET` is `'healthcare'` or `'general'`.
 */
export function createApp(options: CreateAppOptions = {}): AurxServerApp {
  const env = options.env ?? process.env;

  let platformStorage: PlatformStorageAdapter;
  let vectorStore: VectorStoreAdapter;

  if (options.platformStorage) {
    platformStorage = options.platformStorage;
    vectorStore = options.vectorStore ?? options.platformStorage;
  } else if (options.vectorStore) {
    vectorStore = options.vectorStore;
    platformStorage = isPlatformStorage(options.vectorStore)
      ? options.vectorStore
      : new SqliteHybridStore({ dbPath: ':memory:' });
  } else if (env.AURX_STORAGE_DRIVER === 'sqlite') {
    const sqliteStore = new SqliteHybridStore({ dbPath: env.AURX_SQLITE_PATH ?? ':memory:' });
    platformStorage = sqliteStore;
    vectorStore = sqliteStore;
  } else {
    vectorStore = new JsonVectorStoreAdapter();
    platformStorage = new SqliteHybridStore({ dbPath: ':memory:' });
  }

  const parser = options.parser ?? new PdfTextExtractor();
  const providerResolver = options.providerResolver ?? createProviderResolver(env);
  const connectors = options.connectors ?? createDefaultConnectorRegistry();
  const vault =
    options.vault ??
    new CredentialVault({
      encryptionKey: env.AURX_ENCRYPTION_KEY,
      nodeEnv: env.NODE_ENV ?? process.env.NODE_ENV,
    });
  const defaultTier = (env.AURX_PLAN_TIER as PlanTier | undefined) ?? 'developer';
  const usageMeter = new UsageMeterService(platformStorage, defaultTier);
  const auditLog = new AuditLogService(platformStorage);

  const defaultResolved = providerResolver();
  const ingestionService = new IngestionService(
    vectorStore,
    parser,
    defaultResolved.embedding
  );
  const syncOrchestrator = new SyncOrchestrator({
    storage: platformStorage,
    connectors,
    vault,
    embedding: defaultResolved.embedding,
    usageMeter,
    auditLog,
  });

  const domainPreset = resolveDomainPreset(env.AURX_DOMAIN_PRESET);
  const ragAgentService = new RagAgentService(
    vectorStore,
    providerResolver,
    domainPreset,
    usageMeter,
    auditLog
  );

  const app = new Hono();
  app.onError(errorHandler);

  app.use(
    '/api/*',
    cors({
      origin: resolveCorsOrigin(env.AURX_CORS_ORIGINS ?? env.AURX_CORS_ORIGIN),
      allowMethods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization', 'X-Aurx-Auth-Token', 'X-Aurx-Org-Id'],
    })
  );

  app.use('/api/v1/*', createAuthMiddleware(env, platformStorage));
  app.use('/api/v1/chat/*', createRateLimiter(options.rateLimit));

  const api = new Hono();
  api.route(
    '/',
    createHealthRoutes({
      vectorStore,
      defaultProvider: () => providerResolver().provider,
    })
  );
  api.route('/', createDocumentRoutes({ vectorStore, ingestionService }));
  api.route(
    '/',
    createChatRoutes({
      ragAgentService,
      timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    })
  );
  api.route('/', createOrgRoutes({ storage: platformStorage, auditLog }));
  api.route('/', createProjectRoutes({ storage: platformStorage, auditLog }));
  api.route(
    '/',
    createSourceRoutes({
      storage: platformStorage,
      connectors,
      vault,
      syncOrchestrator,
      usageMeter,
      auditLog,
    })
  );
  api.route(
    '/',
    createWebhookRoutes({
      storage: platformStorage,
      syncOrchestrator,
      webhookSecret: env.AURX_GITHUB_WEBHOOK_SECRET,
    })
  );
  api.route('/', createInsightRoutes({ storage: platformStorage }));
  api.route('/', createUsageRoutes({ usageMeter }));

  app.route('/api/v1', api);

  return {
    app,
    vectorStore,
    platformStorage,
    ingestionService,
    ragAgentService,
    syncOrchestrator,
    usageMeter,
    auditLog,
    vault,
  };
}
