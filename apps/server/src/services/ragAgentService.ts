import { randomUUID } from 'node:crypto';
import type {
  PlatformStorageAdapter,
  RetrievedChunk,
  VectorStoreAdapter,
} from '@aurx/core/adapters';
import {
  buildEngineeringPrompt,
  buildGroundedPrompt,
  classifyQueryIntent,
  mapCitations,
} from '@aurx/core/rag';
import {
  DEFAULT_MIN_CONFIDENCE,
  DEFAULT_TOP_K,
  type ChatStreamRequest,
  type DomainPreset,
  type ModelProvider,
  type SSEEvent,
  type UserRole,
} from '@aurx/core/schema';
import {
  detectEmergencyTriage,
  redactPhi,
  redactSecrets,
  scanOutputLeakage,
} from '@aurx/core/security';
import {
  ProviderUpstreamError,
  type ProviderResolver,
  type ResolvedProvider,
} from '../adapters/llmProviders.js';
import type { AuditLogService } from './auditLogService.js';
import type { UsageMeterService } from './usageMeterService.js';

const STREAM_HOLDBACK_CHARS = 64;
const MAX_TOOL_ITERATIONS = 4;

export interface StreamChatOptions {
  roles?: UserRole[];
  domainPreset?: DomainPreset;
  organizationId?: string;
  projectIds?: string[];
  sourceIds?: string[];
  actorId?: string;
}

interface ParsedToolCall {
  name: string;
  arguments: Record<string, unknown>;
}

function isPlatformStorage(store: VectorStoreAdapter): store is PlatformStorageAdapter {
  return typeof (store as PlatformStorageAdapter).queryScoped === 'function';
}

function parseToolCallDirective(text: string): ParsedToolCall | null {
  const match = /<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/i.exec(text);
  if (!match?.[1]) return null;
  try {
    const parsed = JSON.parse(match[1]) as { name?: string; arguments?: Record<string, unknown> };
    if (parsed.name && typeof parsed.name === 'string') {
      return { name: parsed.name, arguments: parsed.arguments ?? {} };
    }
  } catch {
    return null;
  }
  return null;
}

export class RagAgentService {
  constructor(
    private readonly vectorStore: VectorStoreAdapter,
    private readonly providerResolver: ProviderResolver,
    private readonly defaultDomainPreset: DomainPreset = 'engineering',
    private readonly usageMeter?: UsageMeterService,
    private readonly auditLog?: AuditLogService
  ) {}

  resolveProvider(requestedProvider?: ModelProvider): ResolvedProvider {
    return this.providerResolver(requestedProvider);
  }

  private async runReadOnlyTool(
    toolCall: ParsedToolCall,
    resolved: ResolvedProvider,
    scope: {
      organizationId?: string;
      projectIds?: string[];
      sourceIds?: string[];
      roles: UserRole[];
    }
  ): Promise<{ chunks: RetrievedChunk[]; summary: string }> {
    const store = isPlatformStorage(this.vectorStore) ? this.vectorStore : null;

    if (toolCall.name === 'retrieve_knowledge') {
      const query = String(toolCall.arguments.query ?? '');
      const topK = Number(toolCall.arguments.topK ?? DEFAULT_TOP_K);
      const [emb] = await resolved.embedding.embed([query]);
      const chunks = store
        ? await store.queryScoped(query, emb ?? [], topK, {
            organizationId: scope.organizationId,
            projectIds: scope.projectIds,
            sourceIds: scope.sourceIds,
            roles: scope.roles,
          })
        : await this.vectorStore.query(query, emb ?? [], topK, undefined, scope.roles);
      return { chunks, summary: `Retrieved ${chunks.length} chunks` };
    }

    if (toolCall.name === 'lookup_document_chunk' && store) {
      const docId = String(toolCall.arguments.documentId ?? '');
      const chunkIdx = Number(toolCall.arguments.chunkIndex ?? 0);
      const found = await store.getChunkByIndex(docId, chunkIdx, {
        organizationId: scope.organizationId,
        projectIds: scope.projectIds,
        roles: scope.roles,
      });
      const chunks: RetrievedChunk[] = found.map((c) => ({ ...c, score: 0.9 }));
      return { chunks, summary: `Looked up ${chunks.length} adjacent chunk(s)` };
    }

    if (toolCall.name === 'search_symbols' && store) {
      const symbolQuery = String(toolCall.arguments.symbolQuery ?? '');
      const symbolKind = toolCall.arguments.symbolKind
        ? String(toolCall.arguments.symbolKind)
        : undefined;
      const found = await store.searchSymbols(symbolQuery, {
        organizationId: scope.organizationId,
        projectIds: scope.projectIds,
        roles: scope.roles,
        symbolKind,
      });
      const chunks: RetrievedChunk[] = found.map((c) => ({ ...c, score: 0.92 }));
      return { chunks, summary: `Matched ${chunks.length} symbol chunk(s)` };
    }

    if (toolCall.name === 'traverse_edges' && store && scope.organizationId) {
      const target = String(toolCall.arguments.target ?? '');
      const edges = await store.traverseEdges(
        scope.organizationId,
        scope.projectIds ?? [],
        target
      );
      if (edges.length === 0) return { chunks: [], summary: '0 edges matched' };
      const summary = edges
        .slice(0, 10)
        .map((e) => `${e.fromSymbol ?? e.fromDocId} --[${e.edgeType}]--> ${e.toTarget}`)
        .join('\n');
      return { chunks: [], summary: `Found ${edges.length} edge(s):\n${summary}` };
    }

    if (toolCall.name === 'list_project_sources' && store && scope.organizationId) {
      const allSources = await store.listSources(
        scope.organizationId,
        scope.projectIds?.length === 1 ? scope.projectIds[0] : undefined
      );
      const sources = scope.projectIds
        ? allSources.filter((s) => scope.projectIds!.includes(s.projectId))
        : allSources;
      return {
        chunks: [],
        summary: `Connected sources (${sources.length}): ${sources.map((s) => `${s.name} (${s.provider}:${s.status})`).join(', ')}`,
      };
    }

    return { chunks: [], summary: `Tool ${toolCall.name} returned no results` };
  }

  async streamChat(
    request: ChatStreamRequest,
    emit: (event: SSEEvent) => Promise<void> | void,
    signal: AbortSignal,
    resolvedProvider?: ResolvedProvider,
    options: StreamChatOptions = {}
  ): Promise<void> {
    const resolved = resolvedProvider ?? this.resolveProvider(request.provider);
    const roles: UserRole[] =
      options.roles && options.roles.length > 0 ? options.roles : ['patient'];
    const domainPreset: DomainPreset = options.domainPreset ?? this.defaultDomainPreset;
    const topK = request.topK ?? DEFAULT_TOP_K;
    const minScore = request.minScore ?? DEFAULT_MIN_CONFIDENCE;
    const organizationId = options.organizationId ?? request.organizationId;
    const projectIds =
      options.projectIds ?? (request.projectId ? [request.projectId] : undefined);
    const sourceIds = options.sourceIds ?? request.sourceIds;

    const retrievalStepId = `step_${randomUUID()}`;
    const synthesisStepId = `step_${randomUUID()}`;

    try {
      // Deterministic pre-LLM emergency triage gate — strictly healthcare preset only
      if (domainPreset === 'healthcare') {
        const triage = detectEmergencyTriage(request.message, { domainPreset });
        if (triage.isEmergency && triage.guidance) {
          await emit({
            event: 'step',
            data: {
              stepId: `step_${randomUUID()}`,
              type: 'tool',
              label: 'Emergency triage check',
              status: 'done',
              detail: `Acute trigger detected (${triage.category ?? 'emergency'})`,
            },
          });
          await emit({ event: 'token', data: { delta: triage.guidance } });
          await emit({ event: 'done', data: { finishReason: 'stop' } });
          return;
        }
      }

      const sanitizedMessage =
        domainPreset === 'healthcare' ? redactPhi(request.message, { domainPreset }) : request.message;
      const sanitizedHistory = request.history?.map((turn) => ({
        ...turn,
        content: domainPreset === 'healthcare' ? redactPhi(turn.content, { domainPreset }) : turn.content,
      }));

      const intent =
        domainPreset === 'engineering' ? classifyQueryIntent(sanitizedMessage) : 'general';

      await emit({
        event: 'step',
        data: {
          stepId: retrievalStepId,
          type: 'retrieval',
          label: 'Searching knowledge base',
          status: 'running',
        },
      });

      const [queryEmbedding] = await resolved.embedding.embed([sanitizedMessage]);
      const store = isPlatformStorage(this.vectorStore) ? this.vectorStore : null;

      // Only apply tenant scoping when multi-tenant org is explicitly active
      const candidates = store && organizationId
        ? await store.queryScoped(sanitizedMessage, queryEmbedding ?? [], topK, {
            organizationId,
            projectIds,
            sourceIds,
            roles,
          })
        : await this.vectorStore.query(
            sanitizedMessage,
            queryEmbedding ?? [],
            topK,
            undefined,
            roles
          );

      let filteredChunks = candidates.filter((chunk) => chunk.score >= minScore);

      if (signal.aborted) {
        await emit({ event: 'done', data: { finishReason: 'aborted' } });
        return;
      }

      if (filteredChunks.length === 0) {
        await emit({
          event: 'step',
          data: {
            stepId: retrievalStepId,
            type: 'retrieval',
            label: 'Searching knowledge base',
            status: 'done',
            detail: '0 chunks above threshold',
          },
        });
        await emit({
          event: 'retrieval_empty',
          data: {
            message:
              'No supporting sources were found in the indexed knowledge base for this query.',
            threshold: minScore,
          },
        });
        await emit({ event: 'done', data: { finishReason: 'empty' } });
        return;
      }

      await emit({
        event: 'step',
        data: {
          stepId: retrievalStepId,
          type: 'retrieval',
          label: 'Searching knowledge base',
          status: 'done',
          detail: `${filteredChunks.length} chunk${filteredChunks.length === 1 ? '' : 's'} matched`,
        },
      });

      await emit({
        event: 'step',
        data: {
          stepId: synthesisStepId,
          type: 'synthesis',
          label: 'Synthesizing grounded answer',
          status: 'running',
        },
      });

      const buildPromptForPreset = (chunks: RetrievedChunk[], extraContext?: string) => {
        return domainPreset === 'engineering'
          ? buildEngineeringPrompt({
              chunks,
              history: sanitizedHistory,
              userQuery: sanitizedMessage,
              toolObservations: extraContext,
              intent,
            })
          : buildGroundedPrompt({
              chunks,
              history: sanitizedHistory,
              userQuery: sanitizedMessage,
              toolObservations: extraContext,
              domainPreset,
            });
      };

      // Bounded read-only tool loop (max MAX_TOOL_ITERATIONS)
      let toolObservations = '';
      let finalFullResponse = '';
      let iterations = 0;

      const collectOrStream = async (
        llm: ResolvedProvider['llm'],
        systemPrompt: string,
        streamToClient: boolean
      ): Promise<string> => {
        let full = '';
        let pending = '';
        for await (const rawDelta of llm.streamChat({
          systemPrompt,
          messages: [{ role: 'user', content: sanitizedMessage }],
          signal,
        })) {
          if (signal.aborted) break;
          full += rawDelta.replace(/\r/g, '');
          if (streamToClient) {
            pending += rawDelta.replace(/\r/g, '');
            pending = scanOutputLeakage(pending, { domainPreset }).content;
            if (pending.length > STREAM_HOLDBACK_CHARS) {
              const cut = pending.length - STREAM_HOLDBACK_CHARS;
              const safePrefix = pending.slice(0, cut);
              pending = pending.slice(cut);
              if (safePrefix) {
                await emit({ event: 'token', data: { delta: safePrefix } });
              }
            }
          }
        }
        if (streamToClient && !signal.aborted && pending.length > 0) {
          const finalScanned = scanOutputLeakage(pending, { domainPreset }).content;
          if (finalScanned) {
            await emit({ event: 'token', data: { delta: finalScanned } });
          }
        }
        return full;
      };

      const runWithFallback = async (
        systemPrompt: string,
        streamToClient: boolean
      ): Promise<string> => {
        try {
          return await collectOrStream(resolved.llm, systemPrompt, streamToClient);
        } catch (err) {
          if (
            !signal.aborted &&
            err instanceof ProviderUpstreamError &&
            err.retryable &&
            resolved.fallbackLlm
          ) {
            return await collectOrStream(resolved.fallbackLlm, systemPrompt, streamToClient);
          }
          throw err;
        }
      };

      // First pass: check if LLM emits a <tool_call> directive; if not, stream directly
      // For streaming UX with standard providers, buffer only if '<tool_call>' prefix is seen,
      // otherwise stream directly with holdback.
      while (iterations < MAX_TOOL_ITERATIONS) {
        const prompt = buildPromptForPreset(filteredChunks, toolObservations || undefined);
        let full = '';
        let pending = '';
        let toolDetected = false;
        let streamedAny = false;

        const streamOrDetectTool = async (llm: ResolvedProvider['llm']) => {
          full = '';
          pending = '';
          toolDetected = false;
          for await (const rawDelta of llm.streamChat({
            systemPrompt: prompt,
            messages: [{ role: 'user', content: sanitizedMessage }],
            signal,
          })) {
            if (signal.aborted) break;
            const cleanDelta = rawDelta.replace(/\r/g, '');
            full += cleanDelta;
            pending += cleanDelta;

            if (full.trimStart().startsWith('<tool_call>')) {
              toolDetected = true;
              continue;
            }

            pending = scanOutputLeakage(pending, { domainPreset }).content;
            if (pending.length > STREAM_HOLDBACK_CHARS) {
              const cut = pending.length - STREAM_HOLDBACK_CHARS;
              const safePrefix = pending.slice(0, cut);
              pending = pending.slice(cut);
              if (safePrefix) {
                streamedAny = true;
                await emit({ event: 'token', data: { delta: safePrefix } });
              }
            }
          }
          if (!toolDetected && !signal.aborted && pending.length > 0) {
            const finalScanned = scanOutputLeakage(pending, { domainPreset }).content;
            if (finalScanned) {
              streamedAny = true;
              await emit({ event: 'token', data: { delta: finalScanned } });
            }
          }
        };

        try {
          await streamOrDetectTool(resolved.llm);
        } catch (err) {
          if (
            !signal.aborted &&
            !streamedAny &&
            err instanceof ProviderUpstreamError &&
            err.retryable &&
            resolved.fallbackLlm
          ) {
            await streamOrDetectTool(resolved.fallbackLlm);
          } else {
            throw err;
          }
        }

        if (signal.aborted) break;

        if (toolDetected) {
          const parsed = parseToolCallDirective(full);
          if (parsed && iterations < MAX_TOOL_ITERATIONS - 1) {
            iterations++;
            const toolStepId = `step_${randomUUID()}`;
            await emit({
              event: 'step',
              data: {
                stepId: toolStepId,
                type: 'tool',
                label: `Running ${parsed.name}`,
                status: 'running',
              },
            });
            const toolRes = await this.runReadOnlyTool(parsed, resolved, {
              organizationId,
              projectIds,
              sourceIds,
              roles,
            });
            if (toolRes.chunks.length > 0) {
              const existingIds = new Set(filteredChunks.map((c) => c.id));
              for (const c of toolRes.chunks) {
                if (!existingIds.has(c.id)) {
                  filteredChunks.push(c);
                  existingIds.add(c.id);
                }
              }
            }
            toolObservations += `\n[${parsed.name}]: ${toolRes.summary}`;
            await emit({
              event: 'step',
              data: {
                stepId: toolStepId,
                type: 'tool',
                label: `Running ${parsed.name}`,
                status: 'done',
                detail: toolRes.summary.slice(0, 120),
              },
            });
            continue;
          }
          // Max iterations reached or invalid tool call: run one final synthesis without tool loop
          finalFullResponse = await runWithFallback(
            buildPromptForPreset(filteredChunks, toolObservations || undefined),
            true
          );
          break;
        }

        finalFullResponse = scanOutputLeakage(full, { domainPreset }).content;
        break;
      }

      if (signal.aborted) {
        await emit({
          event: 'step',
          data: {
            stepId: synthesisStepId,
            type: 'synthesis',
            label: 'Synthesizing grounded answer',
            status: 'error',
            detail: 'Request aborted',
          },
        });
        await emit({ event: 'done', data: { finishReason: 'aborted' } });
        return;
      }

      const { citations } = mapCitations(finalFullResponse, filteredChunks);

      if (organizationId) {
        await this.usageMeter?.recordEvent(organizationId, 'query', 1, { intent });
        await this.auditLog?.record({
          organizationId,
          actorId: options.actorId ?? 'anonymous',
          action: 'query.execute',
          targetId: projectIds?.[0],
          metadata: { intent, citationCount: citations.length },
        });
      }

      await emit({
        event: 'step',
        data: {
          stepId: synthesisStepId,
          type: 'synthesis',
          label: 'Synthesizing grounded answer',
          status: 'done',
        },
      });
      await emit({ event: 'citations', data: { citations } });
      await emit({ event: 'done', data: { finishReason: 'stop' } });
    } catch (err) {
      const isAbort =
        signal.aborted || (err instanceof Error && err.name === 'AbortError');
      if (isAbort) {
        await emit({ event: 'done', data: { finishReason: 'aborted' } });
        return;
      }

      const isUpstream = err instanceof ProviderUpstreamError;
      const rawMessage = err instanceof Error ? err.message : 'Stream failed.';
      await emit({
        event: 'error',
        data: {
          code: isUpstream ? 'PROVIDER_UNAVAILABLE' : 'STREAM_ERROR',
          message: redactSecrets(
            domainPreset === 'healthcare' ? redactPhi(rawMessage, { domainPreset }) : rawMessage
          ),
          retryable: isUpstream ? err.retryable : false,
        },
      });
      await emit({ event: 'done', data: { finishReason: 'error' } });
    }
  }
}
