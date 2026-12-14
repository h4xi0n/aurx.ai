import type { DomainPreset } from '../schema/config.js';

const SECRET_PATTERNS: Array<{ pattern: RegExp; replacement: string }> = [
  // OpenAI / Anthropic style keys (e.g., sk-..., sk-proj-..., sk-ant-...)
  { pattern: /\bsk-[A-Za-z0-9_-]{8,}\b/g, replacement: '[REDACTED]' },
  // Google / Gemini API keys
  { pattern: /\bAIza[A-Za-z0-9_-]{10,}\b/g, replacement: '[REDACTED]' },
  // Authorization Bearer tokens
  { pattern: /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, replacement: 'Bearer [REDACTED]' },
  // Generic api_key / apiKey / token key-value assignments
  {
    pattern: /\b(api[_-]?key|secret[_-]?key|access[_-]?token)\s*[:=]\s*['"]?[A-Za-z0-9._-]{8,}['"]?/gi,
    replacement: '$1=[REDACTED]',
  },
];

const PHI_PATTERNS: Array<{ pattern: RegExp; replacement: string }> = [
  // Social Security Numbers (123-45-6789, 123 45 6789, or labeled 9-digit SSN)
  { pattern: /\b\d{3}[-\s]\d{2}[-\s]\d{4}\b/g, replacement: '[REDACTED_SSN]' },
  {
    pattern: /\b(?:SSN|Social\s*Security(?:\s*Number)?)\s*[:#-]?\s*\d{9}\b/gi,
    replacement: '[REDACTED_SSN]',
  },
  // Medical Record Numbers / Patient IDs
  {
    pattern: /\b(?:MRN|Medical\s*Record\s*(?:Number|No\.?|#)|Patient\s*ID)\s*[:#-]?\s*[A-Z0-9-]{4,16}\b/gi,
    replacement: '[REDACTED_MRN]',
  },
  // Email addresses
  {
    pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    replacement: '[REDACTED_EMAIL]',
  },
  // Phone numbers (US/North America formats with separators or parentheses)
  {
    pattern: /(?:\+?1[-.\s]?)?(?:\(\d{3}\)|\b\d{3})[-.\s]?\d{3}[-.\s]\d{4}\b/g,
    replacement: '[REDACTED_PHONE]',
  },
  // Labeled Dates of Birth
  {
    pattern:
      /\b(?:DOB|Date\s*of\s*Birth|Birth\s*Date|Born)\s*[:#-]?\s*(?:\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}[/-]\d{1,2}[/-]\d{1,2}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{2,4})\b/gi,
    replacement: '[REDACTED_DOB]',
  },
];

/**
 * Redacts API keys, Bearer tokens, and secret-like credentials from strings
 * before logging, error reporting, or telemetry emission.
 */
export function redactSecrets(input: string): string {
  if (!input) return input;
  let result = input;
  for (const { pattern, replacement } of SECRET_PATTERNS) {
    result = result.replace(pattern, replacement);
  }
  return result;
}

/**
 * Redacts Protected Health Information (PHI) — SSN, MRN, phone, email, and labeled DOB —
 * before embedding, LLM prompting, or application logging.
 * When `options.domainPreset` is provided and not `'healthcare'`, returns input unchanged.
 */
export function redactPhi(
  input: string,
  options?: { domainPreset?: DomainPreset }
): string {
  if (options?.domainPreset && options.domainPreset !== 'healthcare') {
    return input;
  }
  if (!input) return input;
  let result = input;
  for (const { pattern, replacement } of PHI_PATTERNS) {
    result = result.replace(pattern, replacement);
  }
  return result;
}
