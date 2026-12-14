import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ChatMessage, Citation } from '@aurx/core';
import { CitationInspector } from './CitationInspector.js';
import { MessageBubble } from './MessageBubble.js';

const ENGINEERING_CITATION: Citation = {
  index: 1,
  documentId: 'doc-auth-ts',
  title: 'auth.ts',
  score: 0.95,
  excerpt: 'export function verifyToken(token: string) { return true; }',
  sourceProvider: 'github',
  repoFullName: 'acme/platform-api',
  branch: 'main',
  filePath: 'src/middleware/auth.ts',
  startLine: 14,
  endLine: 32,
  commitSha: 'a1b2c3d4e5f67890',
  symbolName: 'verifyToken',
  externalUrl: 'https://github.com/acme/platform-api/blob/main/src/middleware/auth.ts#L14-L32',
  epistemicTier: 'verified',
};

describe('Engineering Citations & Epistemic Tier Badges', () => {
  it('renders line suffix and epistemic tier badge on MessageBubble citation chip', () => {
    const message: ChatMessage = {
      id: 'msg-1',
      role: 'assistant',
      content: 'Token verification happens in `verifyToken` [1].',
      status: 'complete',
      citations: [ENGINEERING_CITATION],
      createdAt: Date.now(),
    };
    const onOpenCitation = vi.fn();

    render(<MessageBubble message={message} onOpenCitation={onOpenCitation} />);

    const chip = screen.getByRole('button', { name: '[1] auth.ts' });
    expect(chip).toHaveTextContent(':14-32');
    expect(chip).toHaveTextContent('Verified');

    fireEvent.click(chip);
    expect(onOpenCitation).toHaveBeenCalledWith(ENGINEERING_CITATION);
  });

  it('renders full engineering provenance and safe external link in CitationInspector', () => {
    const onClose = vi.fn();

    render(
      <CitationInspector
        citation={ENGINEERING_CITATION}
        breakpoint="desktop"
        onClose={onClose}
      />
    );

    expect(screen.getByTestId('aurx-citation-epistemic')).toHaveTextContent('Verified');
    const provenance = screen.getByTestId('aurx-citation-provenance');
    expect(provenance).toHaveTextContent('acme/platform-api @ main');
    expect(provenance).toHaveTextContent('src/middleware/auth.ts:14-32');
    expect(provenance).toHaveTextContent('verifyToken');
    expect(provenance).toHaveTextContent('a1b2c3d');
    expect(provenance).toHaveTextContent('github');

    const link = screen.getByTestId('aurx-citation-external-link');
    expect(link).toHaveAttribute('href', ENGINEERING_CITATION.externalUrl);
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('blocks unsafe javascript: externalUrl and renders unknown epistemic tier as Undocumented', () => {
    const unsafeCitation: Citation = {
      index: 2,
      documentId: 'doc-adr',
      title: 'ADR-004',
      score: 0.4,
      excerpt: 'No rationale recorded.',
      externalUrl: 'javascript:alert(1)',
      epistemicTier: 'unknown',
    };

    render(
      <CitationInspector
        citation={unsafeCitation}
        breakpoint="desktop"
        onClose={vi.fn()}
      />
    );

    expect(screen.getByTestId('aurx-citation-epistemic')).toHaveTextContent('Undocumented');
    expect(screen.queryByTestId('aurx-citation-external-link')).toBeNull();
  });
});
