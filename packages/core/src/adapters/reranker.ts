import type { RetrievedChunk } from './types.js';

export type QueryIntent =
  | 'codebase_understanding'
  | 'decision_discovery'
  | 'api_intelligence'
  | 'bug_investigation'
  | 'impact_analysis'
  | 'onboarding'
  | 'doc_drafting'
  | 'general';

export interface RerankContext {
  query: string;
  intent: QueryIntent;
  topK: number;
}

export interface RerankerAdapter {
  rerank(chunks: RetrievedChunk[], context: RerankContext): Promise<RetrievedChunk[]> | RetrievedChunk[];
}
