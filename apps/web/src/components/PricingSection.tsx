import { withBasePath } from '../routing.js';

export interface PricingSectionProps {
  onNavigate?: (path: string) => void;
  onCtaClick?: (ctaId: string) => void;
}

interface PricingTier {
  id: 'developer' | 'team' | 'enterprise';
  name: string;
  price: string;
  cadence: string;
  deployment: string;
  summary: string;
  limits: string[];
  ctaLabel: string;
  highlighted?: boolean;
}

const PRICING_TIERS: PricingTier[] = [
  {
    id: 'developer',
    name: 'Developer',
    price: '$0',
    cadence: 'forever',
    deployment: 'Self-Hosted Docker / Local SQLite+FTS5',
    summary: 'Full single-node engineering intelligence for solo devs and open-source teams.',
    limits: [
      'Up to 3 connected GitHub repos or Drive folders',
      'Up to 5,000 indexed code & doc files',
      'Capabilities A–G + 4-tier epistemic honesty',
      'Embeddable @aurx/react & <aurx-chat> SDKs',
    ],
    ctaLabel: 'Launch Local Workspace',
  },
  {
    id: 'team',
    name: 'Team',
    price: '$29',
    cadence: 'per active engineer / mo',
    deployment: 'Managed SaaS or Self-Hosted',
    summary: 'Shared engineering brain across multi-repo teams with automated webhook sync.',
    limits: [
      'Up to 25 connected repos & Google Drive folders',
      'Incremental GitHub webhook + Drive delta sync',
      'Project-scoped RBAC & scoped aurx_live_ API keys',
      'Usage metering, ADR discovery & impact explorer',
    ],
    ctaLabel: 'Start Team Workspace',
    highlighted: true,
  },
  {
    id: 'enterprise',
    name: 'Enterprise',
    price: 'Custom',
    cadence: 'annual contract',
    deployment: 'VPC / Air-Gapped Docker + Caddy TLS',
    summary: 'Strict data residency, unlimited repositories, and full compliance governance.',
    limits: [
      'Unlimited repositories, projects & seats',
      'AES-256-GCM CredentialVault & key rotation',
      'Append-only security audit logs & SSO/RBAC',
      'Dedicated onboarding & custom connector SLAs',
    ],
    ctaLabel: 'Explore Self-Hosted Setup',
  },
];

export function PricingSection({ onNavigate, onCtaClick }: PricingSectionProps) {
  return (
    <section id="pricing" className="landing-section">
      <div className="landing-container">
        <div className="landing-section-header">
          <span className="landing-eyebrow">Deployment &amp; Pricing</span>
          <h2 className="landing-section-title">
            Self-hosted freedom or managed SaaS scale
          </h2>
          <p className="landing-section-desc">
            Start free on a single Docker container with built-in SQLite+FTS5, or
            scale across your entire engineering organization.
          </p>
        </div>

        <div className="pricing-grid" data-testid="pricing-section">
          {PRICING_TIERS.map((tier) => (
            <article
              key={tier.id}
              className={`pricing-card ${tier.highlighted ? 'pricing-card--featured' : ''}`}
            >
              <div className="pricing-card-top">
                <span className="feature-tag">{tier.deployment}</span>
                <h3 className="pricing-tier-name">{tier.name}</h3>
                <div className="pricing-price-row">
                  <span className="pricing-price">{tier.price}</span>
                  <span className="pricing-cadence">{tier.cadence}</span>
                </div>
                <p className="feature-desc">{tier.summary}</p>
              </div>

              <ul className="pricing-features">
                {tier.limits.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>

              <a
                href={withBasePath('/app')}
                className={`landing-btn ${tier.highlighted ? 'landing-btn--primary' : ''}`}
                onClick={(e) => {
                  onCtaClick?.(`pricing_${tier.id}`);
                  if (onNavigate) {
                    e.preventDefault();
                    onNavigate('/app');
                  }
                }}
              >
                {tier.ctaLabel}
              </a>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
