import type { RetrievedChunk } from '../adapters/types.js';
import type { Citation } from '../schema/entities.js';

const MAX_EXCERPT_CHARS = 280;

function truncateExcerpt(text: string): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= MAX_EXCERPT_CHARS) {
    return normalized;
  }
  const slice = normalized.slice(0, MAX_EXCERPT_CHARS - 3);
  const lastSpace = slice.lastIndexOf(' ');
  const cleanCut = lastSpace > 180 ? slice.slice(0, lastSpace) : slice;
  return `${cleanCut.trimEnd()}...`;
}

export interface MapCitationsResult {
  sanitizedText: string;
  citations: Citation[];
}

/**
 * Maps valid `[n]` citation markers in response text to retrieved chunks in order
 * of appearance, truncates excerpts to <= 280 chars, and strips out-of-range `[m]`
 * phantom markers from the rendered output.
 */
export function mapCitations(
  responseText: string,
  retrievedChunks: RetrievedChunk[]
): MapCitationsResult {
  const seen = new Set<number>();
  const citations: Citation[] = [];

  const sanitizedText = responseText
    .replace(/\[(\d+)\]/g, (full, rawNum: string) => {
      const index = Number.parseInt(rawNum, 10);
      if (index < 1 || index > retrievedChunks.length) {
        // Strip phantom out-of-range citation marker
        return '';
      }

      if (!seen.has(index)) {
        seen.add(index);
        const chunk = retrievedChunks[index - 1];
        const citation: Citation = {
          index,
          documentId: chunk.documentId,
          title: chunk.title,
          score: Math.min(1, Math.max(0, chunk.score)),
          excerpt: truncateExcerpt(chunk.content),
          location: chunk.location,
        };
        if (chunk.sourceProvider) citation.sourceProvider = chunk.sourceProvider;
        if (chunk.repoFullName) citation.repoFullName = chunk.repoFullName;
        if (chunk.branch) citation.branch = chunk.branch;
        if (chunk.externalPath) citation.filePath = chunk.externalPath;
        if (chunk.startLine !== undefined) citation.startLine = chunk.startLine;
        if (chunk.endLine !== undefined) citation.endLine = chunk.endLine;
        if (chunk.commitSha) citation.commitSha = chunk.commitSha;
        if (chunk.externalUrl) citation.externalUrl = chunk.externalUrl;
        if (chunk.symbolName) citation.symbolName = chunk.symbolName;
        citations.push(citation);
      }

      return full;
    })
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([.,;!?])/g, '$1')
    .trim();

  return {
    sanitizedText,
    citations,
  };
}
