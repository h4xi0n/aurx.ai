import { z } from 'zod';
import { ModelProviderSchema } from './config.js';
import {
  AgentStepStatusSchema,
  AgentStepTypeSchema,
  CitationSchema,
  DocumentVisibilitySchema,
  IngestedDocumentSchema,
  MessageRoleSchema,
  UserRoleSchema,
} from './entities.js';

export const MAX_UPLOAD_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
export const ALLOWED_UPLOAD_EXTENSIONS = ['.md', '.txt', '.json', '.pdf'] as const;
export const DEFAULT_MIN_CONFIDENCE = 0.25;
export const DEFAULT_TOP_K = 5;
export const DEFAULT_TIMEOUT_MS = 15_000;

export const HistoryTurnSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().max(4000),
});
export type HistoryTurn = z.infer<typeof HistoryTurnSchema>;

/** Request payload schema for `POST /api/v1/chat/stream`. */
export const ChatStreamRequestSchema = z.object({
  sessionId: z.string().min(1),
  message: z.string().min(1).max(4000),
  history: z.array(HistoryTurnSchema).max(20).optional(),
  topK: z.number().int().min(1).max(20).optional(),
  minScore: z.number().min(0).max(1).optional(),
  provider: ModelProviderSchema.optional(),
  audience: UserRoleSchema.optional(),
  organizationId: z.string().min(1).optional(),
  projectId: z.string().min(1).optional(),
  sourceIds: z.array(z.string().min(1)).optional(),
});
export type ChatStreamRequest = z.infer<typeof ChatStreamRequestSchema>;

export const RetrieveRequestSchema = z.object({
  query: z.string().min(1).max(1000),
  topK: z.number().int().min(1).max(20).optional(),
  minScore: z.number().min(0).max(1).optional(),
  documentIds: z.array(z.string().min(1)).optional(),
  roles: z.array(UserRoleSchema).optional(),
  visibility: z.array(DocumentVisibilitySchema).optional(),
  organizationId: z.string().min(1).optional(),
  projectIds: z.array(z.string().min(1)).optional(),
  sourceIds: z.array(z.string().min(1)).optional(),
});
export type RetrieveRequest = z.infer<typeof RetrieveRequestSchema>;

export const HealthResponseSchema = z.object({
  ok: z.boolean(),
  provider: ModelProviderSchema,
  indexedDocs: z.number().int().nonnegative(),
  indexedChunks: z.number().int().nonnegative(),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const DocumentsListResponseSchema = z.object({
  documents: z.array(IngestedDocumentSchema),
});
export type DocumentsListResponse = z.infer<typeof DocumentsListResponseSchema>;

export const DocumentUploadResponseSchema = z.object({
  document: IngestedDocumentSchema,
});
export type DocumentUploadResponse = z.infer<typeof DocumentUploadResponseSchema>;

export const ApiErrorResponseSchema = z.object({
  code: z.string().min(1),
  message: z.string().min(1),
});
export type ApiErrorResponse = z.infer<typeof ApiErrorResponseSchema>;

export const SSEStepEventSchema = z.object({
  event: z.literal('step'),
  data: z.object({
    stepId: z.string().min(1),
    type: AgentStepTypeSchema,
    label: z.string().min(1),
    status: AgentStepStatusSchema,
    detail: z.string().optional(),
  }),
});

export const SSETokenEventSchema = z.object({
  event: z.literal('token'),
  data: z.object({
    delta: z.string(),
  }),
});

export const SSECitationsEventSchema = z.object({
  event: z.literal('citations'),
  data: z.object({
    citations: z.array(CitationSchema),
  }),
});

export const SSERetrievalEmptyEventSchema = z.object({
  event: z.literal('retrieval_empty'),
  data: z.object({
    message: z.string(),
    threshold: z.number().min(0).max(1),
  }),
});

export const SSEErrorEventSchema = z.object({
  event: z.literal('error'),
  data: z.object({
    code: z.string().min(1),
    message: z.string().min(1),
    retryable: z.boolean(),
  }),
});

export const SSEDoneEventSchema = z.object({
  event: z.literal('done'),
  data: z.object({
    finishReason: z.enum(['stop', 'empty', 'aborted', 'error']),
  }),
});

/** Discriminated union of typed SSE frames emitted by `POST /api/v1/chat/stream`. */
export const SSEEventSchema = z.discriminatedUnion('event', [
  SSEStepEventSchema,
  SSETokenEventSchema,
  SSECitationsEventSchema,
  SSERetrievalEmptyEventSchema,
  SSEErrorEventSchema,
  SSEDoneEventSchema,
]);
export type SSEEvent = z.infer<typeof SSEEventSchema>;

/** JSON Schema definition for the `retrieve_knowledge` hybrid vector + BM25 RAG tool. */
export const RETRIEVE_KNOWLEDGE_TOOL_SCHEMA = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  name: 'retrieve_knowledge',
  description:
    'Searches the indexed AURX.AI knowledge base using hybrid dense vector + BM25 lexical retrieval and returns ranked document chunks.',
  parameters: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        minLength: 1,
        maxLength: 1000,
        description: "Natural-language search query extracted from the user's request.",
      },
      topK: {
        type: 'integer',
        minimum: 1,
        maximum: 20,
        description: 'Maximum number of top-ranked chunks to return.',
      },
      minScore: {
        type: 'number',
        minimum: 0,
        maximum: 1,
        description:
          'Minimum normalized hybrid relevance score [0.0, 1.0] required to include a chunk.',
      },
      documentIds: {
        type: 'array',
        items: {
          type: 'string',
          minLength: 1,
        },
        description:
          'Optional allowlist of specific ingested document IDs to scope retrieval; pass empty array [] to search all documents.',
      },
    },
    required: ['query', 'topK', 'minScore', 'documentIds'],
    additionalProperties: false,
  },
} as const;

/** JSON Schema definition for fetching a cited chunk and its surrounding context. */
export const LOOKUP_DOCUMENT_CHUNK_TOOL_SCHEMA = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  name: 'lookup_document_chunk',
  description:
    'Retrieves a specific chunk and its adjacent context from an already-cited document by documentId and chunkIndex.',
  parameters: {
    type: 'object',
    properties: {
      documentId: {
        type: 'string',
        minLength: 1,
        description: 'Unique identifier of the ingested document.',
      },
      chunkIndex: {
        type: 'integer',
        minimum: 0,
        description: 'Zero-based index of the target chunk within the document.',
      },
    },
    required: ['documentId', 'chunkIndex'],
    additionalProperties: false,
  },
} as const;

/** JSON Schema definition for searching indexed code symbols by name or kind. */
export const SEARCH_SYMBOLS_TOOL_SCHEMA = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  name: 'search_symbols',
  description:
    'Searches indexed code symbols (functions, classes, methods, interfaces, routes) by symbol name or kind within authorized project sources.',
  parameters: {
    type: 'object',
    properties: {
      symbolQuery: {
        type: 'string',
        minLength: 1,
        maxLength: 200,
        description: 'Symbol name or prefix to match (e.g., RagAgentService, /api/v1/chat/stream).',
      },
      symbolKind: {
        type: 'string',
        description: 'Optional symbol kind filter (function, class, method, interface, type, route, config).',
      },
      limit: {
        type: 'integer',
        minimum: 1,
        maximum: 20,
      },
    },
    required: ['symbolQuery'],
    additionalProperties: false,
  },
} as const;

/** JSON Schema definition for traversing code-to-doc and import dependency edges. */
export const TRAVERSE_EDGES_TOOL_SCHEMA = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  name: 'traverse_edges',
  description:
    'Traverses relational knowledge edges (imports, defines, documents, calls_endpoint, supersedes, references) for impact analysis and API intelligence.',
  parameters: {
    type: 'object',
    properties: {
      target: {
        type: 'string',
        minLength: 1,
        maxLength: 300,
        description: 'Document ID, symbol name, file path, or endpoint path to traverse from/to.',
      },
      edgeType: {
        type: 'string',
        description: 'Optional edge type filter (imports, defines, documents, calls_endpoint, supersedes, references).',
      },
    },
    required: ['target'],
    additionalProperties: false,
  },
} as const;

/** JSON Schema definition for listing authorized connected knowledge sources in the project. */
export const LIST_PROJECT_SOURCES_TOOL_SCHEMA = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  name: 'list_project_sources',
  description:
    'Lists connected knowledge sources (GitHub repositories, Google Drive folders, manual uploads) authorized for the current project.',
  parameters: {
    type: 'object',
    properties: {
      projectId: {
        type: 'string',
        description: 'Optional project ID to filter sources.',
      },
    },
    additionalProperties: false,
  },
} as const;
