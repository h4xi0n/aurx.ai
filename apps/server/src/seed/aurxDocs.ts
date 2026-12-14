import type { VectorStoreAdapter } from '@aurx/core/adapters';
import type { DocumentVisibility, UserRole } from '@aurx/core/schema';
import type { IngestionService } from '../services/ingestionService.js';

/** Default knowledge base documents (3 public AURX.AI docs + 1 internal clinical RBAC doc). */
export const DEFAULT_AURX_DOCS: Array<{
  id: string;
  filename: string;
  content: string;
  visibility?: DocumentVisibility;
  allowedRoles?: UserRole[];
}> = [
  {
    id: 'aurx-overview',
    filename: 'aurx-overview.md',
    visibility: 'public',
    content: `# Aurx RAG SDK Overview

## Grounded Retrieval-Augmented Generation
Aurx is a zero-Docker RAG AI Agent Chatbot SDK and server runtime. Every assistant response is strictly grounded in indexed knowledge-base excerpts with inline numeric citations [1], [2], and [3].

## Zero-Hallucination Threshold Gate
Before invoking any language model, Aurx scores candidate chunks using hybrid dense vector cosine similarity (weight 0.6) and BM25 lexical matching (weight 0.4). If no chunk meets the configured minConfidence threshold (default 0.25), Aurx short-circuits with a retrieval_empty event instead of fabricating an answer.

## Supported Document Formats
Aurx ingests Markdown (.md), plain text (.txt), JSON (.json), and text-based PDF (.pdf) files up to 5 MB. Scanned or image-only PDFs with no extractable text are rejected with EMPTY_PDF_TEXT.`,
  },
  {
    id: 'aurx-sdk-quickstart',
    filename: 'aurx-sdk-quickstart.md',
    visibility: 'public',
    content: `# Aurx SDK Quickstart & Configuration

## React Component Integration
Install @aurx/react and @aurx/core to mount the declarative <AurxChat /> component. Configure agentName, modelProvider ('mock' | 'openai' | 'anthropic' | 'gemini' | 'ollama'), knowledgeSources, and theme ('light' | 'dark' | 'system').

## Universal Web Component
Use @aurx/embed to mount <aurx-chat> inside an isolated Shadow DOM or call Aurx.init(config) from any framework or static HTML page.

## Security & API Key Isolation
Provider API keys such as OPENAI_API_KEY, ANTHROPIC_API_KEY, and GEMINI_API_KEY reside strictly in apps/server environment variables and are never stored or bundled in client SDKs.`,
  },
  {
    id: 'aurx-streaming-webhooks',
    filename: 'aurx-streaming-architecture.md',
    visibility: 'public',
    content: `# Streaming Protocol & Resilience

## Server-Sent Events (SSE)
POST /api/v1/chat/stream emits typed SSE frames: step (retrieval and synthesis progress), token (streamed response deltas), citations (verified source excerpts), retrieval_empty (zero-hallucination fallback), error, and done.

## Offline Queue & Demo Replay
When the browser is offline, @aurx/core queues pending prompts in IndexedDB (aurx-db) with localStorage and in-memory fallbacks. If the server is unreachable or rate-limited (HTTP 429), the showcase enters Demo Replay Mode automatically.

## Rate Limiting & Timeouts
Each streaming request is bounded by an AbortController timeout (default 15000 ms) and IP-based rate limiting to prevent unbounded consumption.`,
  },
  {
    id: 'internal-staff-escalation',
    filename: 'internal-staff-escalation.md',
    visibility: 'internal',
    allowedRoles: ['staff', 'admin'],
    content: `# Internal Hospital Clinical Escalation Protocol

## Rapid Response Team (RRT) Activation
Staff must activate the Rapid Response Team via internal paging extension 4401 whenever a patient exhibits acute hemodynamic instability, acute respiratory distress, or sudden neurological deficit.

## Shift Handoff & ICU Transfer Criteria
Charge nurses must document SBAR handoff notes in the internal clinical bridge console and notify the attending hospitalist on duty before initiating telemetry or ICU bed transfers.`,
  },
];

/**
 * Seeds {@link DEFAULT_AURX_DOCS} into an empty vector store, returning the number of ingested docs.
 * No-ops and returns `0` when the store already contains at least one document.
 */
export async function seedDefaultAurxDocs(
  vectorStore: VectorStoreAdapter,
  ingestionService: IngestionService
): Promise<number> {
  const existing = await vectorStore.listDocuments();
  if (existing.length > 0) {
    return 0;
  }

  let seeded = 0;
  for (const doc of DEFAULT_AURX_DOCS) {
    await ingestionService.ingestDocument({
      documentId: doc.id,
      filename: doc.filename,
      data: doc.content,
      visibility: doc.visibility,
      allowedRoles: doc.allowedRoles,
    });
    seeded++;
  }
  return seeded;
}
