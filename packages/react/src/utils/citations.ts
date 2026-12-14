import type { Citation, EpistemicTier } from '@aurx/core';

const EPISTEMIC_LABELS: Record<EpistemicTier, string> = {
  verified: 'Verified',
  evidence_backed: 'Evidence-backed',
  inference: 'Inference',
  unknown: 'Undocumented',
};

/** Returns human-readable label for a 4-tier epistemic classification. */
export function formatEpistemicTierLabel(tier: EpistemicTier): string {
  return EPISTEMIC_LABELS[tier];
}

/** Formats engineering file path + line range, falling back to legacy `location`. */
export function formatCitationLocation(citation: Citation): string | null {
  if (citation.filePath) {
    if (citation.startLine !== undefined) {
      const range =
        citation.endLine !== undefined && citation.endLine !== citation.startLine
          ? `${citation.startLine}-${citation.endLine}`
          : `${citation.startLine}`;
      return `${citation.filePath}:${range}`;
    }
    return citation.filePath;
  }
  return citation.location ?? null;
}

/** Validates external URLs to allow only safe http/https links. */
export function isSafeExternalUrl(url?: string): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}
