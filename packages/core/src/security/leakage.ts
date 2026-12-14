import type { DomainPreset } from '../schema/config.js';
import { redactPhi, redactSecrets } from './redact.js';

export interface OutputLeakageScanResult {
  content: string;
  redacted: boolean;
  findings: string[];
}

const INTERNAL_LEAKAGE_PATTERNS: Array<{
  label: string;
  pattern: RegExp;
  replacement: string;
}> = [
  {
    label: 'internal_prompt_tag',
    pattern:
      /<\/?(?:system_instructions|constraints|tools|few_shot_examples|conversation_history|user_input)\b[^>]*>/gi,
    replacement: '[REDACTED_INTERNAL_TAG]',
  },
  {
    label: 'internal_classification_marker',
    pattern: /\[(?:INTERNAL|RESTRICTED|CONFIDENTIAL|STAFF_ONLY|ADMIN_ONLY)\]/gi,
    replacement: '[REDACTED_MARKER]',
  },
  {
    label: 'internal_acl_metadata',
    pattern: /\b(?:allowedRoles|visibility)\s*[:=]\s*(?:\[[^\]]*\]|['"]?(?:public|internal|restricted)['"]?)/gi,
    replacement: '[REDACTED_ACL]',
  },
  {
    label: 'windows_filesystem_path',
    pattern: /\b[A-Za-z]:\\(?:[^\\\s"'<>]+\\)+[^\\\s"'<>]+/g,
    replacement: '[REDACTED_PATH]',
  },
  {
    label: 'unix_filesystem_path',
    pattern: /(?<![A-Za-z0-9:/])\/(?:etc|var|usr|home|Users|opt|srv)\/[^\s"'<>]+/g,
    replacement: '[REDACTED_PATH]',
  },
];

/**
 * Deterministic post-LLM output scanner that redacts accidental internal prompt tags,
 * classification/ACL markers, filesystem paths, API secrets, and PHI.
 */
export function scanOutputLeakage(
  output: string,
  options?: { domainPreset?: DomainPreset }
): OutputLeakageScanResult {
  if (!output) {
    return { content: output, redacted: false, findings: [] };
  }

  let current = output;
  const findings: string[] = [];

  for (const { label, pattern, replacement } of INTERNAL_LEAKAGE_PATTERNS) {
    const next = current.replace(pattern, replacement);
    if (next !== current) {
      findings.push(label);
      current = next;
    }
  }

  const afterSecrets = redactSecrets(current);
  if (afterSecrets !== current) {
    findings.push('secret');
    current = afterSecrets;
  }

  if (!options?.domainPreset || options.domainPreset === 'healthcare') {
    const afterPhi = redactPhi(current);
    if (afterPhi !== current) {
      findings.push('phi');
      current = afterPhi;
    }
  }

  return {
    content: current,
    redacted: findings.length > 0,
    findings,
  };
}
