import { isSafeUri, sanitizeMarkdownHtml } from '@aurx/core';

/**
 * Converts a subset of Markdown into HTML and sanitizes it via `@aurx/core`
 * `sanitizeMarkdownHtml` to strip dangerous tags, event handlers, and URIs.
 */
export function renderSafeMarkdownHtml(raw: string): string {
  if (!raw) return '';

  // Pre-sanitize raw input so dangerous tags/handlers are stripped before formatting
  let text = sanitizeMarkdownHtml(raw);

  // Code fences ```...```
  text = text.replace(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g, (_m, _lang, code: string) => {
    const escaped = code.replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return `<pre><code>${escaped}</code></pre>`;
  });

  // Inline code `...`
  text = text.replace(/`([^`\n]+)`/g, (_m, code: string) => {
    const escaped = code.replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return `<code>${escaped}</code>`;
  });

  // Headings
  text = text.replace(/^### (.+)$/gm, '<h3>$1</h3>');
  text = text.replace(/^## (.+)$/gm, '<h2>$1</h2>');
  text = text.replace(/^# (.+)$/gm, '<h1>$1</h1>');

  // Bold & italic
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/\*([^*]+)\*/g, '<em>$1</em>');

  // Markdown links [label](url)
  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, url: string) => {
    if (!isSafeUri(url)) {
      return label;
    }
    return `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  });

  // Paragraphs / line breaks
  const blocks = text
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => {
      if (/^<(h[1-6]|pre|ul|ol|blockquote)/.test(block)) {
        return block;
      }
      return `<p>${block.replace(/\n/g, '<br>')}</p>`;
    });

  return sanitizeMarkdownHtml(blocks.join('\n'));
}
