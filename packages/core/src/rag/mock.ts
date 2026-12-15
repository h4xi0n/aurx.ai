import type { EmbeddingAdapter, LLMProviderAdapter } from '../adapters/types.js';
import type { HistoryTurn } from '../schema/api.js';

const MOCK_EMBEDDING_DIM = 256;

function fnv1aHash(str: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function l2Normalize(vec: number[]): number[] {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) {
    sumSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(sumSq);
  if (norm === 0) return vec;
  return vec.map((v) => v / norm);
}

/**
 * Deterministic 256-dimensional signed-trigram + token feature-hashing embedder.
 * Produces reproducible L2-normalized vectors for offline/CI/demo retrieval.
 */
export class MockEmbeddingAdapter implements EmbeddingAdapter {
  readonly dimensions = MOCK_EMBEDDING_DIM;

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((text) => this.embedOne(text));
  }

  embedOne(text: string): number[] {
    const vec = new Array<number>(this.dimensions).fill(0);
    const normalized = text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ');
    const tokens = normalized.split(/\s+/).filter((t) => t.length > 1);

    for (const token of tokens) {
      const tokenHash = fnv1aHash(`tok:${token}`);
      const idx = tokenHash % this.dimensions;
      const sign = (tokenHash & 1) === 0 ? 1 : -1;
      vec[idx] += sign * 2.0;

      // Character trigrams for partial/morphological overlap
      if (token.length >= 3) {
        for (let i = 0; i <= token.length - 3; i++) {
          const tri = token.slice(i, i + 3);
          const triHash = fnv1aHash(`tri:${tri}`);
          const triIdx = triHash % this.dimensions;
          const triSign = (triHash & 1) === 0 ? 1 : -1;
          vec[triIdx] += triSign * 0.5;
        }
      }
    }

    return l2Normalize(vec);
  }
}

interface ParsedPromptChunk {
  id: string;
  title: string;
  text: string;
}

function unescapeXmlText(text: string): string {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function extractContextChunks(systemPrompt: string): ParsedPromptChunk[] {
  // Exclude <few_shot_examples> so example chunks are never mistaken for live <context>.
  const withoutExamples = systemPrompt.replace(/<few_shot_examples>[\s\S]*?<\/few_shot_examples>/g, '');
  const contextMatch = withoutExamples.match(/<context>([\s\S]*?)<\/context>/);
  const contextBody = contextMatch ? contextMatch[1] : withoutExamples;

  const chunks: ParsedPromptChunk[] = [];
  const chunkRegex = /<chunk\s+id="([^"]+)"\s+title="([^"]*)"[^>]*>([\s\S]*?)<\/chunk>/g;
  let match: RegExpExecArray | null;
  while ((match = chunkRegex.exec(contextBody)) !== null) {
    const rawText = match[3]
      .replace(/<\/?untrusted_external_content>/g, '')
      .trim();
    chunks.push({
      id: match[1],
      title: unescapeXmlText(match[2]),
      text: unescapeXmlText(rawText),
    });
  }
  return chunks;
}

function extractUserQuery(systemPrompt: string, messages: HistoryTurn[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'user' && messages[i].content.trim()) {
      return messages[i].content.trim();
    }
  }
  const match = systemPrompt.match(/<user_input>([\s\S]*?)<\/user_input>/);
  return match ? unescapeXmlText(match[1].trim()) : '';
}

const QUERY_STOP_WORDS = new Set([
  'what', 'when', 'where', 'which', 'who', 'whom', 'whose', 'why', 'how',
  'is', 'are', 'was', 'were', 'do', 'does', 'did', 'can', 'could', 'would',
  'should', 'the', 'and', 'for', 'with', 'about', 'from', 'into', 'that', 'this',
]);

function extractQueryTerms(query: string): string[] {
  return query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 2 && !QUERY_STOP_WORDS.has(t));
}

function selectRelevantSentence(text: string, queryTerms: string[]): string {
  const cleaned = text.replace(/^#{1,6}\s+.*$/gm, '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';

  const sentences = cleaned.split(/(?<=[.!?])\s+/).filter((s) => s.trim().length > 0);
  if (sentences.length === 0) return cleaned;

  let bestSentence = sentences[0];
  if (queryTerms.length > 0) {
    let bestScore = -1;
    for (const sentence of sentences) {
      const lower = sentence.toLowerCase();
      let score = 0;
      for (const term of queryTerms) {
        if (lower.includes(term)) score += 1;
      }
      if (score > bestScore) {
        bestScore = score;
        bestSentence = sentence;
      }
    }
  }

  return bestSentence.length > 220 ? bestSentence.slice(0, 217).trimEnd() + '...' : bestSentence;
}

/**
 * Deterministic mock LLM provider that synthesizes a grounded answer from
 * `<context>` chunks with inline `[1]..[k]` citations.
 */
export class MockLLMProvider implements LLMProviderAdapter {
  private readonly chunkDelayMs: number;

  constructor(options?: { chunkDelayMs?: number }) {
    this.chunkDelayMs = options?.chunkDelayMs ?? 15;
  }

  async *streamChat(params: {
    systemPrompt: string;
    messages: HistoryTurn[];
    signal?: AbortSignal;
  }): AsyncIterable<string> {
    const chunks = extractContextChunks(params.systemPrompt);
    const userQuery = extractUserQuery(params.systemPrompt, params.messages);
    const response =
      chunks.length === 0
        ? "I couldn't find supporting information for that in the knowledge base."
        : this.buildGroundedSynthesis(chunks, userQuery);

    const words = response.split(/(\s+)/);
    for (let i = 0; i < words.length; i += 2) {
      if (params.signal?.aborted) {
        return;
      }
      const token = (words[i] ?? '') + (words[i + 1] ?? '');
      if (token) {
        yield token;
      }
      if (this.chunkDelayMs > 0) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, this.chunkDelayMs);
          if (params.signal) {
            const onAbort = () => {
              clearTimeout(timer);
              resolve();
            };
            params.signal.addEventListener('abort', onAbort, { once: true });
          }
        });
      }
    }
  }

  private buildGroundedSynthesis(chunks: ParsedPromptChunk[], userQuery: string): string {
    const queryTerms = extractQueryTerms(userQuery);
    const topChunks = chunks.slice(0, 3);
    const points = topChunks
      .map((chunk) => {
        const sentence = selectRelevantSentence(chunk.text, queryTerms);
        return sentence ? `${sentence} [${chunk.id}]` : '';
      })
      .filter(Boolean);

    if (points.length === 0) {
      return "I couldn't find supporting information for that in the knowledge base.";
    }
    if (points.length === 1) {
      return points[0];
    }
    return `${points[0]}\n\n${points.slice(1).map((p) => `- ${p}`).join('\n')}`;
  }
}
