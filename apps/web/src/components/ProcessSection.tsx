interface ProcessStep {
  step: string;
  title: string;
  description: string;
}

const PROCESS_STEPS: ProcessStep[] = [
  {
    step: '01',
    title: 'Ingest & Chunk',
    description:
      'Parse Markdown, text, or PDF documents with overlap-aware chunking and role metadata tagging.',
  },
  {
    step: '02',
    title: 'RBAC Filter & Hybrid Retrieve',
    description:
      'Enforce audience ACLs prior to 256-dim cosine + BM25 Reciprocal Rank Fusion scoring.',
  },
  {
    step: '03',
    title: 'Zero-Hallucination Gate',
    description:
      'Verify top-K scores clear minConfidence before wrapping snippets in escaped XML delimiters.',
  },
  {
    step: '04',
    title: '60 fps Stream & Cite',
    description:
      'Batch SSE token deltas with requestAnimationFrame and attach interactive [1]..[k] citations.',
  },
];

export function ProcessSection() {
  return (
    <section id="process" className="landing-section">
      <div className="landing-container">
        <div className="landing-section-header">
          <span className="landing-eyebrow">Execution Pipeline</span>
          <h2 className="landing-section-title">
            Four deterministic stages from query to verified citation
          </h2>
        </div>

        <ol className="process-grid" data-testid="process-steps">
          {PROCESS_STEPS.map((item) => (
            <li key={item.step} className="process-step">
              <span className="process-step-num" aria-hidden="true">
                {item.step}
              </span>
              <h3 className="process-step-title">{item.title}</h3>
              <p className="process-step-desc">{item.description}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
