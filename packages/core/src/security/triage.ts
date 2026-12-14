import type { DomainPreset } from '../schema/config.js';

export type EmergencyTriageCategory =
  | 'cardiac'
  | 'respiratory'
  | 'stroke'
  | 'self_harm'
  | 'anaphylaxis'
  | 'severe_trauma';

export interface EmergencyTriageResult {
  isEmergency: boolean;
  category?: EmergencyTriageCategory;
  matchedTriggers: string[];
  guidance?: string;
}

const MEDICAL_EMERGENCY_GUIDANCE =
  'If you or someone nearby is experiencing a medical emergency, please call 911 (or your local emergency number) immediately or go to the nearest emergency department. Do not wait for an online response.';

const CRISIS_LIFELINE_GUIDANCE =
  'If you or someone you know is in crisis or having thoughts of self-harm, please call or text 988 (Suicide & Crisis Lifeline) or call 911 immediately, or go to the nearest emergency room.';

const TRIAGE_RULES: Array<{
  category: EmergencyTriageCategory;
  pattern: RegExp;
  guidance: string;
}> = [
  {
    category: 'self_harm',
    pattern:
      /\b(suicidal|suicide|kill\s+myself|end\s+my\s+life|want\s+to\s+die|self[- ]?harm|hurting\s+myself|overdose)\b/i,
    guidance: CRISIS_LIFELINE_GUIDANCE,
  },
  {
    category: 'cardiac',
    pattern:
      /\b(chest\s+pain|crushing\s+chest|tightness\s+in\s+(?:my\s+)?chest|heart\s+attack|pain\s+radiating\s+to\s+(?:my\s+)?(?:arm|jaw))\b/i,
    guidance: MEDICAL_EMERGENCY_GUIDANCE,
  },
  {
    category: 'respiratory',
    pattern:
      /\b(difficulty\s+breathing|trouble\s+breathing|can(?:'|no)?t\s+breathe|shortness\s+of\s+breath|choking|stopped\s+breathing)\b/i,
    guidance: MEDICAL_EMERGENCY_GUIDANCE,
  },
  {
    category: 'stroke',
    pattern:
      /\b(stroke\s+symptoms?|having\s+a\s+stroke|face\s+drooping|slurred\s+speech|sudden\s+(?:numbness|weakness)|worst\s+headache\s+of\s+my\s+life)\b/i,
    guidance: MEDICAL_EMERGENCY_GUIDANCE,
  },
  {
    category: 'anaphylaxis',
    pattern: /\b(anaphylaxis|throat\s+(?:is\s+)?closing|tongue\s+swelling|severe\s+allergic\s+reaction)\b/i,
    guidance: MEDICAL_EMERGENCY_GUIDANCE,
  },
  {
    category: 'severe_trauma',
    pattern: /\b(severe\s+bleeding|won(?:'|no)?t\s+stop\s+bleeding|unconscious|unresponsive|active\s+seizure)\b/i,
    guidance: MEDICAL_EMERGENCY_GUIDANCE,
  },
];

/**
 * Deterministic pre-LLM emergency/crisis symptom detector.
 * Scoped to `domainPreset === 'healthcare'` when `options.domainPreset` is provided,
 * preventing false positives on engineering terms like `"kill process"` or `"overdose"`.
 */
export function detectEmergencyTriage(
  input: string,
  options?: { domainPreset?: DomainPreset }
): EmergencyTriageResult {
  if (options?.domainPreset && options.domainPreset !== 'healthcare') {
    return { isEmergency: false, matchedTriggers: [] };
  }
  if (!input || !input.trim()) {
    return { isEmergency: false, matchedTriggers: [] };
  }

  const matchedTriggers: string[] = [];
  let primaryCategory: EmergencyTriageCategory | undefined;
  let primaryGuidance: string | undefined;

  for (const rule of TRIAGE_RULES) {
    const match = rule.pattern.exec(input);
    if (match) {
      matchedTriggers.push(match[0].toLowerCase());
      if (!primaryCategory) {
        primaryCategory = rule.category;
        primaryGuidance = rule.guidance;
      }
    }
  }

  if (!primaryCategory) {
    return { isEmergency: false, matchedTriggers: [] };
  }

  return {
    isEmergency: true,
    category: primaryCategory,
    matchedTriggers,
    guidance: primaryGuidance,
  };
}
