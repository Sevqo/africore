import { useState } from 'react';
import { serviceCatalog, type WorkspaceKind } from '../../../src/marketplace/catalog';
import { serviceFamilies } from '../../../src/marketplace/families';
import { WORKSPACE_ALL_APPS_CAP_MINOR } from '../../../src/marketplace/pricing-catalog';

const DOMAIN_HIGHLIGHTS: Record<
  string,
  { dealsWith: string; outcome: string; featuredRoute: string; featuredCta: string }
> = {
  'finance-payments': {
    dealsWith: 'Invoicing, multi-provider payments, reconciliation, expenses, cash flow and double-entry accounting.',
    outcome: 'Keep every billed shilling, confirmed receipt and balanced journal aligned in one ledger.',
    featuredRoute: '/products/pay',
    featuredCta: 'Explore Finance & Pay',
  },
  'commerce-customers': {
    dealsWith: 'Customer records, CRM pipelines, product catalogs, quotations, retail POS and online storefronts.',
    outcome: 'Move from first inquiry to counter or online checkout without re-entering customer or catalog data.',
    featuredRoute: '/apps/sales',
    featuredCta: 'Explore Commerce & Sales',
  },
  'inventory-supply': {
    dealsWith: 'Multi-warehouse stock tracking, reservations, supplier purchasing, deliveries and fulfillment.',
    outcome: 'Know exactly what is on hand, reserved for orders or arriving from suppliers.',
    featuredRoute: '/apps/inventory',
    featuredCta: 'Explore Inventory & Supply',
  },
  'people-work': {
    dealsWith: 'Employee directories, leave & attendance, team projects, discussions and shared calendars.',
    outcome: 'Coordinate teams, deadlines and people operations alongside your business records.',
    featuredRoute: '/apps/work',
    featuredCta: 'Explore People & Work',
  },
  'intelligence-automation': {
    dealsWith: 'Financial insights, 90-day cash forecasts, read-only AI explanations and approval-backed workflows.',
    outcome: 'Spot trends early and automate routine follow-ups under explicit workspace rules.',
    featuredRoute: '/products/intelligence',
    featuredCta: 'Explore Intelligence & AI',
  },
  'identity-trust': {
    dealsWith: 'Business Passport profiles, verification evidence, signed credentials and corroborating relationships.',
    outcome: 'Share verifiable business proof selectively with partners without exposing private books.',
    featuredRoute: '/products/business-passport',
    featuredCta: 'Explore Identity & Trust',
  },
  'data-integrations': {
    dealsWith: 'Authorized connectors, structured data pipelines, public websites, REST APIs and signed webhooks.',
    outcome: 'Connect external tools or build custom integrations with strict sandbox isolation.',
    featuredRoute: '/developers',
    featuredCta: 'Explore Data & APIs',
  },
  documents: {
    dealsWith: 'Private encrypted files, folders, version history, per-file sharing and review requests.',
    outcome: 'Attach contracts, receipts and HR files directly to the records they support.',
    featuredRoute: '/apps/documents',
    featuredCta: 'Explore Documents',
  },
};

export function ServiceFinder() {
  const [kind, setKind] = useState<WorkspaceKind>('business');
  const eligibleFamilies = serviceFamilies
    .map((family) => {
      const matchingServices = serviceCatalog.filter(
        (s) => family.services.includes(s.id) && s.kinds.includes(kind),
      );
      return { family, matchingServices };
    })
    .filter((entry) => entry.matchingServices.length > 0);

  return (
    <section className="learning-paths" id="service-finder">
      <span className="eyebrow">Organized by business area · Not an overwhelming list</span>
      <h2>What AfriCore handles for your workspace.</h2>
      <p>
        Instead of picking through dozens of individual tools upfront, start with the operational
        areas that matter to your team. Every capability activates cleanly inside your workspace.
      </p>
      <div className="learning-filters">
        <label>
          Workspace type
          <select value={kind} onChange={(e) => setKind(e.target.value as WorkspaceKind)}>
            <option value="business">Business</option>
            <option value="personal">Personal</option>
            <option value="developer">Developer</option>
          </select>
        </label>
      </div>
      <p role="status">
        {eligibleFamilies.length} capability {eligibleFamilies.length === 1 ? 'area' : 'areas'}{' '}
        available for {kind} workspaces.
      </p>
      <div className="lesson-grid">
        {eligibleFamilies.map(({ family, matchingServices }) => {
          const highlight = DOMAIN_HIGHLIGHTS[family.id];
          const primaryService = matchingServices[0]?.id;
          return (
            <article key={family.id} className="service-finder-card">
              <div className="service-finder-meta">
                <span className="badge">{matchingServices.length} capabilities</span>
                <span className="service-finder-rate">
                  {family.recommendedApps.length
                    ? `${family.recommendedApps.length} connected ${family.recommendedApps.length === 1 ? 'app' : 'apps'}`
                    : 'Core workspace'}
                </span>
              </div>
              <h3>{family.name}</h3>
              <p>
                <strong>Deals with:</strong> {highlight?.dealsWith || family.description}
              </p>
              <p>{highlight?.outcome || family.description}</p>
              <div className="service-finder-actions">
                <button
                  type="button"
                  className="text-link"
                  onClick={() => window.location.assign(`/products#${family.id}`)}
                >
                  View services in this area →
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() =>
                    window.location.assign(
                      primaryService
                        ? `/app?create=${kind}&service=${encodeURIComponent(primaryService)}`
                        : `/app?create=${kind}`,
                    )
                  }
                >
                  Open {family.name}
                </button>
              </div>
            </article>
          );
        })}
      </div>
      <p className="service-finder-footnote">
        Sandbox evaluation is KSh 0 with customer charging disabled; commercial SME workspaces are
        capped at KSh {(WORKSPACE_ALL_APPS_CAP_MINOR / 100).toLocaleString('en-KE')}/month.
        External providers, live collection and institutional verification remain gated by explicit
        configuration and authorization. Capital remains deferred.
      </p>
    </section>
  );
}
