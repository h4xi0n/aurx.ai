import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { AURX_ALL_CSS, AURX_STYLES_CSS, AURX_TOKENS_CSS } from './cssText.js';

const stylesDir = dirname(fileURLToPath(import.meta.url));

function normalizeCss(css: string): string {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*([{}:;,])\s*/g, '$1')
    .trim();
}

describe('cssText parity', () => {
  it('keeps AURX_TOKENS_CSS synchronized with tokens.css', () => {
    const rawTokens = readFileSync(resolve(stylesDir, 'tokens.css'), 'utf8');
    expect(normalizeCss(AURX_TOKENS_CSS)).toBe(normalizeCss(rawTokens));
  });

  it('keeps AURX_STYLES_CSS synchronized with aurx.css', () => {
    const rawStyles = readFileSync(resolve(stylesDir, 'aurx.css'), 'utf8');
    expect(normalizeCss(AURX_STYLES_CSS)).toBe(normalizeCss(rawStyles));
  });

  it('includes flex-safe textarea sizing and scroll containment in AURX_ALL_CSS', () => {
    expect(AURX_ALL_CSS).toContain('min-width: 0;');
    expect(AURX_ALL_CSS).toContain('overscroll-behavior-y: contain;');
    expect(AURX_ALL_CSS).toContain('resize: none;');
    expect(AURX_ALL_CSS).toContain('flex-shrink: 0;');
    expect(AURX_ALL_CSS).toContain('min-height: 0;');
    expect(AURX_TOKENS_CSS).toContain('--aurx-border: #71717a;');
    expect(AURX_STYLES_CSS).toContain(".aurx-root[data-viewport='mobile'] .aurx-header");
    expect(AURX_STYLES_CSS).toContain('flex-wrap: wrap;');
  });
});
