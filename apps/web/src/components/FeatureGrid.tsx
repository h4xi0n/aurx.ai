interface FeatureItem {
  id: string;
  tag: string;
  title: string;
  description: string;
}

const AURX_FEATURES: FeatureItem[] = [
  {
    id: 'hybrid-rag-gate',
    tag: 'Engineering RAG & Epistemic Honesty',
    title: 'AST + Identifier Hybrid Retrieval',
    description:
      'Combines vector similarity, FTS5 BM25, and exact camelCase/snake_case/route tokenization with 4-tier epistemic framing (Verified, Evidence-backed, Inference, Undocumented).',
  },
  {
    id: 'rbac-security',
    tag: 'Connectors & Multi-Tenant RBAC',
    title: 'GitHub, Google Drive & AES-256-GCM Vault',
    description:
      'Incremental Load/Poll/Slim-prune sync across repos and Drive folders, pre-retrieval org/project SQL filtering, and <untrusted_external_content> prompt isolation.',
  },
  {
    id: 'universal-sdk',
    tag: 'Workspace + Embeddable SDK',
    title: 'Engineering Workspace & <aurx-chat>',
    description:
      'Full 7-view Engineering Intelligence Workspace plus adaptive @aurx/react and Shadow DOM @aurx/embed SDKs with clickable file:line citations.',
  },
];

const CAPABILITIES_AG = [
  { code: 'A', name: 'Codebase Understanding', detail: 'Explain modules, symbols, and call paths with exact file:line citations.' },
  { code: 'B', name: 'Decision Discovery', detail: 'Trace ADRs and RFCs — explicitly marks Undocumented when no ADR exists.' },
  { code: 'C', name: 'API Intelligence', detail: 'Map routes, Zod/OpenAPI contracts, and auth middleware.' },
  { code: 'D', name: 'Bug Investigation', detail: 'Correlate error codes, stack symbols, and recent commits.' },
  { code: 'E', name: 'Impact Analysis', detail: 'Traverse imports, dependents, and doc edges before merging.' },
  { code: 'F', name: 'Developer Onboarding', detail: 'Progressive architecture walkthroughs grounded in live repos.' },
  { code: 'G', name: 'Doc Assistant', detail: 'Drafts accurate specs and runbooks from exports and routes.' },
];

export function FeatureGrid() {
  return (
    <section id="capabilities" className="landing-section">
      <div className="landing-container">
        <div className="landing-section-header">
          <span className="landing-eyebrow">Capabilities</span>
          <h2 className="landing-section-title">
            Everything required for trustworthy enterprise AI chat
          </h2>
          <p className="landing-section-desc">
            Designed to keep provider keys on the server, prevent prompt
            injection, and adapt effortlessly across Desktop, Tablet, and Mobile.
          </p>
        </div>

        <div className="feature-grid" data-testid="feature-grid">
          {AURX_FEATURES.map((item) => (
            <article key={item.id} className="feature-card">
              <span className="feature-tag">{item.tag}</span>
              <h3 className="feature-title">{item.title}</h3>
              <p className="feature-desc">{item.description}</p>
            </article>
          ))}
        </div>

        <div className="capabilities-ag-strip" data-testid="capabilities-ag-section">
          <div className="capabilities-ag-header">
            <span className="landing-eyebrow">Capabilities A–G</span>
            <h3 className="capabilities-ag-title">Seven specialized engineering workflows</h3>
          </div>
          <div className="capabilities-ag-grid">
            {CAPABILITIES_AG.map((cap) => (
              <div key={cap.code} className="capability-ag-item">
                <span className="capability-ag-badge">{cap.code}</span>
                <div>
                  <strong>{cap.name}</strong>
                  <p>{cap.detail}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
