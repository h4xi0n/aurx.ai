interface StoryBlock {
  id: string;
  eyebrow: string;
  title: string;
  description: string;
  bullets: string[];
  codeLabel: string;
  codePreview: string;
}

const STORY_BLOCKS: StoryBlock[] = [
  {
    id: 'hybrid-rag',
    eyebrow: '01 · Retrieval & Grounding',
    title: 'Hybrid Dense + BM25 with a Zero-Hallucination Gate',
    description:
      'AURX.AI fuses 256-dim dense vector similarity with BM25 lexical scoring via Reciprocal Rank Fusion. If top chunks fall below minConfidence, the gate short-circuits before any LLM call.',
    bullets: [
      'Deterministic citation indexing [1]..[k] mapped to source offsets',
      'Short-circuits low-confidence queries with retrieval_empty',
      'Inspectable reasoning steps streamed before final synthesis',
    ],
    codeLabel: 'packages/core/src/rag/retriever.ts',
    codePreview: `const chunks = hybridRetrieve(query, store, {
  topK: 6,
  minConfidence: 0.25,
  audience: req.user.role,
});
if (chunks.length === 0) return emitRetrievalEmpty();`,
  },
  {
    id: 'rbac-security',
    eyebrow: '02 · Tenant Isolation',
    title: 'Pre-Retrieval RBAC & Escaped XML Prompt Boundaries',
    description:
      'Access control is enforced inside VectorStoreAdapter.query() before scoring—never post-filtered after generation. Untrusted document snippets are wrapped in escaped XML delimiters.',
    bullets: [
      'Server-side X-Aurx-Auth-Token role resolution (public, staff, admin)',
      'Zero provider keys bundled in @aurx/react or @aurx/embed',
      'Strict XSS HTML sanitization on all streamed markdown',
    ],
    codeLabel: 'packages/core/src/rag/prompt.ts',
    codePreview: `<retrieved_context index="1" doc="aurx-security.md">
  Pre-retrieval ACL filters execute prior to top-K fusion.
</retrieved_context>`,
  },
  {
    id: 'universal-sdk',
    eyebrow: '03 · Universal Drop-In',
    title: 'One Core Contract Across React, Web Components & PWAs',
    description:
      'Mount <AurxChat /> in React 18/19 or drop <aurx-chat> into Vue, Svelte, Astro, or static HTML via Shadow DOM. Both share @aurx/core schemas, offline queue, and IndexedDB storage.',
    bullets: [
      'Desktop 3-pane workspace (>= 1024px) & mobile bottom-sheet UI',
      'Shadow DOM CSS encapsulation via synchronized AURX_ALL_CSS',
      'Graceful offline queue + automatic Demo Replay fallback',
    ],
    codeLabel: 'index.html',
    codePreview: `<aurx-chat
  agent-name="AURX.AI"
  api-base-url="/api/v1"
  theme="light"
></aurx-chat>`,
  },
];

export function StorySection() {
  return (
    <section id="story" className="landing-section">
      <div className="landing-container">
        <div className="landing-section-header">
          <span className="landing-eyebrow">Architecture Story</span>
          <h2 className="landing-section-title">
            Built for production accuracy, isolation, and speed
          </h2>
          <p className="landing-section-desc">
            Every layer from ingestion to browser rendering shares a single
            validated TypeScript contract in <code>@aurx/core</code>.
          </p>
        </div>

        <div className="story-list">
          {STORY_BLOCKS.map((block, index) => (
            <article
              key={block.id}
              className={`story-row ${index % 2 === 1 ? 'story-row--reversed' : ''}`}
            >
              <div className="story-copy">
                <span className="landing-eyebrow">{block.eyebrow}</span>
                <h3 className="story-title">{block.title}</h3>
                <p className="landing-section-desc">{block.description}</p>
                <ul className="story-bullets">
                  {block.bullets.map((bullet) => (
                    <li key={bullet}>{bullet}</li>
                  ))}
                </ul>
              </div>

              <div className="story-card">
                <div className="story-card-header">
                  <code>{block.codeLabel}</code>
                </div>
                <pre
                  className="story-code"
                  tabIndex={0}
                  aria-label={`${block.codeLabel} code snippet`}
                >
                  <code>{block.codePreview}</code>
                </pre>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
