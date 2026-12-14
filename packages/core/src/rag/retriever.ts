import type { RetrievedChunk } from '../adapters/types.js';
import type { QueryIntent, RerankContext, RerankerAdapter } from '../adapters/reranker.js';
import {
  resolveAllowedRoles,
  type DocumentChunk,
  type DocumentVisibility,
  type UserRole,
} from '../schema/entities.js';
import { DEFAULT_MIN_CONFIDENCE, DEFAULT_TOP_K } from '../schema/api.js';

const STOPWORDS = new Set([
  'a',
  'an',
  'and',
  'are',
  'as',
  'at',
  'be',
  'by',
  'for',
  'from',
  'has',
  'he',
  'in',
  'is',
  'it',
  'its',
  'of',
  'on',
  'or',
  'that',
  'the',
  'to',
  'was',
  'were',
  'will',
  'with',
  'what',
  'when',
  'where',
  'which',
  'who',
  'how',
  'do',
  'does',
  'did',
  'can',
  'could',
  'should',
  'would',
]);

export function tokenizeForBm25(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

/**
 * Extracts exact code identifiers, camelCase/snake_case symbols, dot-paths,
 * HTTP routes (`/api/v1/...`), error codes (`RATE_LIMIT_EXCEEDED`), and
 * commit SHAs without stripping punctuation that distinguishes code tokens.
 */
export function tokenizeIdentifiers(text: string): string[] {
  if (!text) return [];
  const tokens = new Set<string>();
  const rawMatches =
    text.match(/[A-Za-z0-9_./:-]+/g) ?? [];

  for (const raw of rawMatches) {
    const cleaned = raw.replace(/^[.:-]+|[.:/-]+$/g, '');
    if (cleaned.length < 2) continue;

    const lower = cleaned.toLowerCase();
    // Preserve exact identifier, route, error code, dot-path, or SHA
    if (
      cleaned.includes('_') ||
      cleaned.includes('/') ||
      cleaned.includes('.') ||
      /[a-z][A-Z]/.test(cleaned) ||
      /^[A-Z0-9_]{3,}$/.test(cleaned) ||
      /^[0-9a-f]{7,40}$/i.test(cleaned)
    ) {
      tokens.add(lower);
    }

    // Also split camelCase & snake_case sub-tokens for partial symbol matching
    const subParts = cleaned
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .split(/[_\s./:-]+/)
      .map((p) => p.toLowerCase())
      .filter((p) => p.length > 1 && !STOPWORDS.has(p));
    for (const part of subParts) {
      tokens.add(part);
    }
  }

  return Array.from(tokens);
}

export function computeIdentifierMatchScore(query: string, documentText: string, symbolName?: string): number {
  const qIds = tokenizeIdentifiers(query);
  if (qIds.length === 0) return 0;
  const docIds = new Set(tokenizeIdentifiers(`${symbolName ?? ''} ${documentText}`));
  if (docIds.size === 0) return 0;

  let hits = 0;
  for (const q of qIds) {
    if (docIds.has(q)) hits++;
  }
  const base = hits / qIds.length;
  if (symbolName && qIds.includes(symbolName.toLowerCase())) {
    return Math.min(1, base + 0.25);
  }
  return Math.min(1, base);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0) return 0;
  return dot / denom;
}

/**
 * Computes BM25 (k1 = 1.5, b = 0.75) scores for a query across documents,
 * min-max normalized to [0, 1].
 */
export function computeBm25Scores(query: string, documents: string[]): number[] {
  if (documents.length === 0) return [];
  const queryTerms = tokenizeForBm25(query);
  if (queryTerms.length === 0) return documents.map(() => 0);

  const docTokens = documents.map((doc) => tokenizeForBm25(doc));
  const totalLen = docTokens.reduce((sum, toks) => sum + toks.length, 0);
  const avgDocLen = totalLen / documents.length || 1;
  const k1 = 1.5;
  const b = 0.75;

  const docFreq = new Map<string, number>();
  for (const toks of docTokens) {
    const unique = new Set(toks);
    for (const term of unique) {
      docFreq.set(term, (docFreq.get(term) ?? 0) + 1);
    }
  }

  const rawScores = docTokens.map((toks) => {
    if (toks.length === 0) return 0;
    const tfMap = new Map<string, number>();
    for (const t of toks) {
      tfMap.set(t, (tfMap.get(t) ?? 0) + 1);
    }

    let score = 0;
    const N = documents.length;
    for (const qTerm of queryTerms) {
      const df = docFreq.get(qTerm) ?? 0;
      if (df === 0) continue;
      // Add-1 smoothed IDF so single-document corpora still score positive
      const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      const tf = tfMap.get(qTerm) ?? 0;
      if (tf === 0) continue;
      const denom = tf + k1 * (1 - b + b * (toks.length / avgDocLen));
      score += idf * ((tf * (k1 + 1)) / denom);
    }
    return score;
  });

  const maxScore = Math.max(...rawScores);
  if (maxScore <= 0) return rawScores.map(() => 0);

  return rawScores.map((s) => s / maxScore);
}

export interface HybridRetrieveParams {
  query: string;
  queryEmbedding: number[];
  chunks: DocumentChunk[];
  topK?: number;
  minScore?: number;
  documentIds?: string[];
  /** Verified caller roles used for pre-retrieval ACL trimming (defaults to ['patient']). */
  roles?: UserRole[];
  /** Optional visibility tier filter applied pre-retrieval. */
  visibility?: DocumentVisibility[];
  /** Mandatory tenant organization filter when multi-tenant mode is active. */
  organizationId?: string;
  /** Optional project allowlist filter applied pre-retrieval. */
  projectIds?: string[];
  /** Optional connected source allowlist filter applied pre-retrieval. */
  sourceIds?: string[];
  /** Optional query intent for engineering-aware reranking. */
  intent?: QueryIntent;
  /** Optional custom reranker adapter. */
  reranker?: RerankerAdapter;
}

export class HeuristicEngineeringReranker implements RerankerAdapter {
  rerank(chunks: RetrievedChunk[], context: RerankContext): RetrievedChunk[] {
    const queryIds = new Set(tokenizeIdentifiers(context.query));
    const isCodeIntent =
      context.intent === 'codebase_understanding' ||
      context.intent === 'api_intelligence' ||
      context.intent === 'bug_investigation' ||
      context.intent === 'impact_analysis';
    const isDocIntent =
      context.intent === 'decision_discovery' ||
      context.intent === 'onboarding' ||
      context.intent === 'doc_drafting';

    return [...chunks]
      .map((chunk) => {
        let boost = 0;
        if (chunk.symbolName && queryIds.has(chunk.symbolName.toLowerCase())) {
          boost += 0.08;
        }
        if (chunk.externalPath && queryIds.has(chunk.externalPath.toLowerCase())) {
          boost += 0.06;
        }
        const isCodeChunk = chunk.symbolKind !== undefined && chunk.symbolKind !== 'doc';
        if (isCodeIntent && isCodeChunk) boost += 0.04;
        if (isDocIntent && !isCodeChunk) boost += 0.04;
        if (context.intent === 'decision_discovery' && /\b(ADR|RFC|decision|supersedes)\b/i.test(`${chunk.title} ${chunk.content}`)) {
          boost += 0.06;
        }
        if (context.intent === 'api_intelligence' && (chunk.symbolKind === 'route' || /\/api\//i.test(chunk.content))) {
          boost += 0.06;
        }
        return {
          ...chunk,
          score: Number(Math.min(1, chunk.score + boost).toFixed(4)),
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, context.topK);
  }
}

/**
 * Checks whether a chunk is authorized for the caller's verified roles and optional visibility filter.
 * Fails closed when `callerRoles` is empty.
 */
export function isChunkAuthorized(
  chunk: DocumentChunk,
  callerRoles: readonly UserRole[],
  allowedVisibility?: readonly DocumentVisibility[]
): boolean {
  if (callerRoles.length === 0) return false;
  const chunkVisibility = chunk.visibility ?? 'public';
  if (allowedVisibility && allowedVisibility.length > 0 && !allowedVisibility.includes(chunkVisibility)) {
    return false;
  }
  const effectiveRoles = resolveAllowedRoles(chunk.visibility, chunk.allowedRoles);
  return callerRoles.some((role) => effectiveRoles.includes(role));
}

/**
 * Performs pre-retrieval ACL filtering followed by hybrid dense cosine + BM25 lexical
 * retrieval with Reciprocal Rank Fusion (k=60) and confidence threshold gating
 * (`hybridScore = 0.6 * dense + 0.4 * bm25Norm >= minScore`).
 */
export function hybridRetrieve(params: HybridRetrieveParams): RetrievedChunk[] {
  const {
    query,
    queryEmbedding,
    chunks,
    topK = DEFAULT_TOP_K,
    minScore = DEFAULT_MIN_CONFIDENCE,
    documentIds,
    roles = ['patient'],
    visibility,
    organizationId,
    projectIds,
    sourceIds,
    intent,
    reranker,
  } = params;

  const allowedIds = documentIds && documentIds.length > 0 ? new Set(documentIds) : null;
  const allowedProjects = projectIds && projectIds.length > 0 ? new Set(projectIds) : null;
  const allowedSources = sourceIds && sourceIds.length > 0 ? new Set(sourceIds) : null;

  // Pre-retrieval security & tenant trimming: filter unauthorized/deleted chunks BEFORE any scoring
  const candidates = chunks.filter((c) => {
    if (c.status && c.status !== 'active') return false;
    if (organizationId && c.organizationId !== organizationId) return false;
    if (allowedProjects && (!c.projectId || !allowedProjects.has(c.projectId))) return false;
    if (allowedSources && (!c.sourceId || !allowedSources.has(c.sourceId))) return false;
    if (allowedIds && !allowedIds.has(c.documentId)) return false;
    return isChunkAuthorized(c, roles, visibility);
  });

  if (candidates.length === 0) return [];

  const bm25Scores = computeBm25Scores(
    query,
    candidates.map((c) => `${c.title} ${c.location} ${c.symbolName ?? ''} ${c.content}`)
  );

  const scored = candidates.map((chunk, idx) => {
    const denseScore = chunk.embedding
      ? Math.max(0, cosineSimilarity(queryEmbedding, chunk.embedding))
      : 0;
    const bm25Score = bm25Scores[idx] ?? 0;
    const idScore = computeIdentifierMatchScore(
      query,
      `${chunk.title} ${chunk.location} ${chunk.externalPath ?? ''} ${chunk.content}`,
      chunk.symbolName
    );
    const lexicalScore = Math.min(1, 0.7 * bm25Score + 0.3 * idScore);
    const hybridScore = 0.55 * denseScore + 0.3 * bm25Score + 0.15 * idScore;

    return {
      chunk,
      denseScore,
      lexicalScore,
      idScore,
      hybridScore,
      idx,
    };
  });

  // Compute RRF ranks (k = 60)
  const byDense = [...scored].sort((a, b) => b.denseScore - a.denseScore);
  const byLexical = [...scored].sort((a, b) => b.lexicalScore - a.lexicalScore);
  const byIdentifier = [...scored].sort((a, b) => b.idScore - a.idScore);

  const denseRank = new Map<number, number>();
  byDense.forEach((item, rank) => denseRank.set(item.idx, rank + 1));

  const lexicalRank = new Map<number, number>();
  byLexical.forEach((item, rank) => lexicalRank.set(item.idx, rank + 1));

  const idRank = new Map<number, number>();
  byIdentifier.forEach((item, rank) => idRank.set(item.idx, rank + 1));

  const kRrf = 60;
  const ranked = scored
    .map((item) => {
      const rrf =
        1 / (kRrf + (denseRank.get(item.idx) ?? scored.length)) +
        1 / (kRrf + (lexicalRank.get(item.idx) ?? scored.length)) +
        1 / (kRrf + (idRank.get(item.idx) ?? scored.length));
      return { ...item, rrf };
    })
    .filter((item) => item.hybridScore >= minScore || item.idScore >= 0.85)
    .sort((a, b) => {
      if (Math.abs(b.hybridScore - a.hybridScore) > 1e-6) {
        return b.hybridScore - a.hybridScore;
      }
      return b.rrf - a.rrf;
    });

  const mapped: RetrievedChunk[] = ranked.map((item) => ({
    ...item.chunk,
    score: Number(item.hybridScore.toFixed(4)),
    denseScore: Number(item.denseScore.toFixed(4)),
    lexicalScore: Number(item.lexicalScore.toFixed(4)),
  }));

  if (reranker) {
    const res = reranker.rerank(mapped, {
      query,
      intent: intent ?? 'general',
      topK,
    });
    if (Array.isArray(res)) return res;
  }

  if (intent && intent !== 'general') {
    return new HeuristicEngineeringReranker().rerank(mapped, { query, intent, topK });
  }

  return mapped.slice(0, topK);
}
