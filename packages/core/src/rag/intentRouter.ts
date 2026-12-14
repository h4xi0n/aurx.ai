import type { QueryIntent } from '../adapters/reranker.js';

const INTENT_RULES: Array<{ intent: QueryIntent; patterns: RegExp[] }> = [
  {
    intent: 'decision_discovery',
    patterns: [
      /\b(why\s+did\s+we|rationale|adr|rfc|architectural\s+decision|design\s+doc|trade-?off|chosen\s+over|supersedes)\b/i,
    ],
  },
  {
    intent: 'impact_analysis',
    patterns: [
      /\b(impact|dependents?|what\s+(?:calls|uses|depends\s+on|breaks)|blast\s+radius|affected\s+(?:files|services|routes)|downstream)\b/i,
    ],
  },
  {
    intent: 'api_intelligence',
    patterns: [
      /\/api\/v\d+\//i,
      /\b(endpoint|route|rest\s+api|openapi|request\s+schema|response\s+schema|status\s+code|webhook|http\s+(?:get|post|put|patch|delete))\b/i,
    ],
  },
  {
    intent: 'bug_investigation',
    patterns: [
      /\b(bug|error|exception|stack\s*trace|crash|failing|failure|500|403|401|429|timeout|debug|root\s+cause|broken|rate_limit)\b/i,
    ],
  },
  {
    intent: 'doc_drafting',
    patterns: [
      /\b(draft|write\s+(?:a|the)\s+(?:doc|readme|adr|spec|runbook|documentation)|generate\s+docs|summarize\s+for\s+docs)\b/i,
    ],
  },
  {
    intent: 'onboarding',
    patterns: [
      /\b(onboard|new\s+developer|getting\s+started|architecture\s+overview|how\s+is\s+the\s+repo\s+structured|walk\s+me\s+through|entry\s*point)\b/i,
    ],
  },
  {
    intent: 'codebase_understanding',
    patterns: [
      /\b(how\s+does|where\s+is|implement(?:ed|ation)|function|class|interface|method|module|symbol)\b/i,
    ],
  },
];

/**
 * Deterministic keyword/pattern intent router mapping engineering queries
 * to Capabilities A–G.
 */
export function classifyQueryIntent(query: string): QueryIntent {
  if (!query || !query.trim()) return 'general';
  for (const rule of INTENT_RULES) {
    if (rule.patterns.some((p) => p.test(query))) {
      return rule.intent;
    }
  }
  return 'codebase_understanding';
}
