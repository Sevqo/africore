import { lazy, Suspense, useEffect } from 'react';
import { PublicDiscovery } from './education/PublicDiscovery';
import { AppsPortfolio } from './apps/AppsPortfolio';
import { discoveryPages } from './education/discoveryPages';
import { ServiceEducationPage } from './education/ServiceEducationPage';
import { serviceEducation } from './education/serviceEducation';
import { RefinedHome } from './education/RefinedHome';
import { usePathname } from './lib/navigation';
import { mobileRedirectTarget } from './lib/mobile-redirect';
const AccountApp = lazy(() =>
  import('./accounts/Accounts').then((m) => ({ default: m.AccountApp })),
);
import { AccountChooser } from './accounts/AccountChooser';
import { DeveloperTutorial } from './education/DeveloperTutorial';
import { ProductEducation } from './education/Components';
import { Learn } from './education/Learn';
import { guides, demoLink } from './education/guides';
import { usePageMetadata } from './education/metadata';
import { footerGroups } from './navigation';
const TrustPublic = lazy(() =>
  import('./trust/TrustPublic').then((m) => ({ default: m.TrustPublic })),
);
import { startDemo } from './demo/transport';
import { publicPageMedia } from './editorial';
const BuyerPortal = lazy(() =>
  import('./operations/BuyerPortal').then((m) => ({ default: m.BuyerPortal })),
);

import { Icon } from './components/Icon';
import { Header } from './components/Header';
import { pages, media } from './content';
import { FeatureSection } from './components/Media';
import { serviceCatalog } from '../../src/marketplace/catalog';
import { appCatalog } from '../../src/apps/catalog';
import {
  WORKSPACE_ALL_APPS_CAP_MINOR,
  commercialRateFor,
} from '../../src/marketplace/pricing-catalog';
const PublicStorefront = lazy(() =>
  import('./commerce/PublicStorefront').then((m) => ({ default: m.PublicStorefront })),
);
const PublicMarketplace = lazy(() =>
  import('./commerce/PublicMarketplace').then((m) => ({ default: m.PublicMarketplace })),
);
const PublicWebsite = lazy(() => import('./apps/PublicWebsite').then((m)=>({default:m.PublicWebsite})));
const PublicAppointment = lazy(() => import('./apps/PublicAppointment').then((m) => ({ default: m.PublicAppointment })));
const Checkout = lazy(() =>
  import('./commerce/CheckoutPage').then((m) => ({ default: m.Checkout })),
);
const PublicPayLink = lazy(() =>
  import('./finance/PublicPayLink').then((m) => ({ default: m.PublicPayLink })),
);
import { AuthPage } from './accounts/AuthPage';
import { Logo } from './components/Logo';
function Footer() {
  return (
    <footer>
      <div className="footer-top">
        <Logo />
        <p>
          {appCatalog.length} connected apps organized across core business domains.
          <br />
          One unified workspace for growing businesses.
        </p>
      </div>
      <div className="footer-links">
        {Object.entries(footerGroups).map(([label, links]) => (
          <div key={label}>
            <h3>{label}</h3>
            {links.map(([text, url]) => (
              <a key={url} href={url}>
                {text}
              </a>
            ))}
          </div>
        ))}
      </div>
      <div className="footer-bottom">
        <span>© {new Date().getFullYear()} AfriCore · Built for what comes next.</span>
        <a href="/privacy">Privacy</a>
        <a href="/terms">Terms</a>
        <span>Kenya · Africa/Nairobi</span>
      </div>
    </footer>
  );
}
function CTA() {
  return (
    <section className="final-cta">
      <span className="eyebrow">Your next chapter starts here</span>
      <h2>
        Build a more
        <br />
        connected business.
      </h2>
      <a className="button" href="/signup">
        Create your workspace <Icon name="right" />
      </a>
      <p>Bring your customers, invoices and business records together.</p>
    </section>
  );
}
function Home() {
  return <RefinedHome />;
}
function Docs() {
  return (
    <main className="docs-page">
      <span className="eyebrow">DEVELOPER DOCUMENTATION · V1</span>
      <h1>Build with clarity.</h1>
      <p>
        The workspace API is served at <code>/api/v1</code>. Existing consent-gated infrastructure
        APIs remain at <code>/v1</code>.
      </p>
      <a className="button" href="/api/openapi.json">
        Download OpenAPI <Icon name="right" />
      </a>
      <DeveloperTutorial />
      <div className="docs-grid">
        {[
          [
            'Getting started',
            'Create a sandbox workspace, add a customer, create an invoice and issue it. Create an application under Developers and generate a credential.',
          ],
          [
            'Authentication',
            'Send Authorization: Bearer <key> and X-Environment: sandbox. Keys are organization-bound, scoped and shown once. Revoke an old key after issuing its replacement. Browser sessions use HttpOnly cookies.',
          ],
          [
            'Payment requests',
            'POST /api/v1/organizations/{org}/payment-requests with {document_id}. Supply a unique Idempotency-Key header. Save the returned checkout URL; its secret is shown once.',
          ],
          [
            'Data & pagination',
            'GET /api/v1/organizations/{org}/records/{kind}?limit=50&offset=0. Supported kinds: customers, orders, invoices, applications, transactions, integrations. Filters: q and status.',
          ],
          [
            'Money & environments',
            'All new workspace amounts use integer minor units and an explicit currency. KES 100.00 is 10000 minor units. Never sum different currencies. Production payment initiation is disabled.',
          ],
          [
            'Errors & rate limits',
            'Errors include error, message and request_id. Validation errors include issues. HTTP 401 requires sign-in; 403 means missing permission; 409 means conflicting state; 429 means rate limited. Global limit: 600 requests per IP per minute. Authentication has a stricter limit.',
          ],
          [
            'Signed webhooks',
            'AfriCore-Signature contains t=<unix seconds>,v1=<hex HMAC-SHA256>. Verify HMAC(secret, timestamp + "." + raw body), reject timestamps older than 5 minutes and deduplicate by AfriCore-Delivery. Never parse and reserialize before verification.',
          ],
          [
            'Retries & replay',
            'Persist delivery attempts with exponential retry (5 attempts), dead-letter status and authorized replay. Delivery is at least once. Replay and retries retain the delivery ID. Poll processing runs every 10 seconds in the API process.',
          ],
          [
            'Sandbox testing',
            'Checkout scenarios: success, failed, delayed, partial, duplicate and reversed. Delayed stays pending; retry success to complete it. Partial and reversal are separate test cases; reversals enter review.',
          ],
          [
            'Changelog · 2026-10-25',
            'Added workspace authentication, organization membership, business records, sandbox checkout, scoped credentials and durable delivery infrastructure. No live payment provider enabled.',
          ],
        ].map(([title, text]) => (
          <article key={title}>
            <h2>{title}</h2>
            <p>{text}</p>
          </article>
        ))}
      </div>
    </main>
  );
}
const headlines: Record<string, string> = {
  '/products/business': 'Customers, orders and payment records. Together.',
  '/products/pay': 'Send a payment link. Follow a trusted result.',
  '/products/reconciliation': 'Know which payment belongs to which order.',
  '/products/invoicing': 'Send invoices. Track what you’re owed.',
  '/products/cash-flow': 'Understand money in, money out and what is missing.',
  '/products/intelligence': 'Turn covered records into clearer decisions.',
  '/products/automations': 'Give repeatable work a visible follow-up.',
  '/products/business-passport': 'Give your business a profile you can share by choice.',
  '/products/trust-network': 'See who confirmed which business relationship.',
  '/products/verifiable-credentials': 'A signed statement. Separate checks for trust.',
  '/products/blockchain-verification': 'Check a proof without publishing private records.',
  '/solutions/social-commerce': 'Turn conversations into organized orders.',
  '/solutions/contractors': 'Keep deliveries, invoices and payments connected.',
};
export function App() {
  return (
    <Suspense
      fallback={
        <main className="account-entry" role="status">
          Loading your destination…
        </main>
      }
    >
      <Application />
    </Suspense>
  );
}
function Application() {
  const path = usePathname();
  usePageMetadata(path);
  const mobileTarget =
    typeof window !== 'undefined' && typeof navigator !== 'undefined'
      ? mobileRedirectTarget(path, window.location.search, window.location.hash)
      : null;
  useEffect(() => {
    if (mobileTarget) {
      window.location.replace(mobileTarget);
    }
  }, [mobileTarget]);
  if (mobileTarget) {
    return (
      <main className="account-entry" role="status">
        Opening AfriCore Mobile…
      </main>
    );
  }
  if (path === '/verify-credential') return <TrustPublic mode="verify" />;
  const appointmentRoute = path.match(/^\/calendar\/(book|manage)\/([A-Za-z0-9_-]{40,60})$/);
  if (appointmentRoute) return <PublicAppointment key={path} mode={appointmentRoute[1] as 'book' | 'manage'} token={appointmentRoute[2]} />;
  if (path.startsWith('/trust/share/')) return <TrustPublic mode="share" />;
  if (path.startsWith('/passport/')) return <TrustPublic mode="profile" />;
  if (path.startsWith('/buyer/')) return <BuyerPortal />;
  if (/^\/sites\/[a-z0-9]+(?:-[a-z0-9]+)*\/?$/.test(path)) return <PublicWebsite slug={path.split('/')[2]} />;
  if (path === '/app' || path.startsWith('/app/') || path === '/auth/callback')
    return <AccountApp />;
  if (path === '/get-started' || path === '/signup') return <AccountChooser />;
  if (path.startsWith('/sign-up/'))
    return ['personal', 'business', 'developer'].includes(path.split('/')[2]) ? (
      <AuthPage mode="signup" kind={path.split('/')[2]} />
    ) : (
      <AccountChooser />
    );
  if (path === '/login') return <AuthPage mode="signin" />;
  if (path === '/forgot-password') return <AuthPage mode="recover" />;
  if (path === '/marketplace' || path === '/marketplace/')
    return <PublicMarketplace environment="production" />;
  if (path === '/marketplace/sandbox' || path === '/marketplace/sandbox/')
    return <PublicMarketplace environment="sandbox" />;
  const storefrontMatch = path.match(
    /^\/s\/(sandbox|production)\/([a-z0-9]+(?:-[a-z0-9]+)*)(?:\/p\/([a-zA-Z0-9-]+))?\/?$/,
  );
  if (storefrontMatch) {
    const [, environment, slug, listingId] = storefrontMatch;
    return (
      <PublicStorefront
        key={environment + '/' + slug}
        environment={environment}
        slug={slug}
        initialListingId={listingId}
      />
    );
  }
  if (path.startsWith('/checkout/')) return <Checkout />;
  if (path.startsWith('/pay/')) {
    const slug = path.slice('/pay/'.length).split('/')[0];
    return <PublicPayLink slug={slug} />;
  }
  if (path === '/demo') {
    startDemo();
    const view = new URLSearchParams(location.search).get('view') || 'Overview';
    location.replace('/app#' + encodeURIComponent(view));
    return <p>Opening demo workspace…</p>;
  }
  if (['/signin', '/signup', '/recover', '/verify', '/reset'].includes(path))
    return <AuthPage mode={path.slice(1)} />;
  const page = pages[path];
  const educationService = Object.entries(serviceEducation).find(
    ([, value]) => value.route === path,
  )?.[0];
  return (
    <>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <Header />
      <main id="main">
        {path === '/apps' || path.startsWith('/apps/') ? (
          <AppsPortfolio path={path} />
        ) : discoveryPages[path] ? (
          <PublicDiscovery path={path} />
        ) : educationService ? (
          <ServiceEducationPage id={educationService} />
        ) : path === '/' ? (
          <Home />
        ) : path === '/learn' || path.startsWith('/learn/') ? (
          <Learn slug={path.split('/')[2]} />
        ) : path === '/docs' ? (
          <Docs />
        ) : page ? (
          <>
            <section className="page-hero">
              <span className="eyebrow">{page.category}</span>
              <h1>{headlines[path] || page.title}</h1>
              <p>{guides[path]?.summary || page.description}</p>
              <div className="actions">
                <a className="button" href={guides[path] ? demoLink(path) : '/signup'}>
                  {guides[path] ? 'Try this workflow' : 'Get started'} <Icon name="right" />
                </a>
                <a className="text-link light" href="/docs">
                  Explore documentation <Icon name="right" />
                </a>
              </div>
              {page.availability && <p className="availability">{page.availability}</p>}
            </section>
            {guides[path] ? (
              <ProductEducation path={path} />
            ) : path === '/pricing' ? (
              <section className="pricing-showcase">
                <div className="pricing-tiers-grid">
                  <article className="pricing-tier-card">
                    <span className="badge">Foundation</span>
                    <h2>KSh 0 / mo</h2>
                    <p className="pricing-tier-sub">Starter directories &amp; Sandbox evaluation</p>
                    <ul>
                      <li>Unlimited staff seats &amp; 11 RBAC roles</li>
                      <li>Customers, Products, Calendar, Income &amp; Passport</li>
                      <li>Full 26-app sandbox evaluation at KSh 0</li>
                    </ul>
                    <a className="secondary-button" href="/get-started">
                      Start free
                    </a>
                  </article>
                  <article className="pricing-tier-card">
                    <span className="badge">Essential Operations</span>
                    <h2>KSh 190 – 290 / mo</h2>
                    <p className="pricing-tier-sub">Per module, per workspace (never per user)</p>
                    <ul>
                      <li>Expenses (KSh 190), Cash Flow, Orders &amp; Fulfillment (KSh 250)</li>
                      <li>Documents e-sign, Website &amp; Intelligence (KSh 290)</li>
                      <li>150 – 1,000 monthly operations included per service</li>
                    </ul>
                    <a className="secondary-button" href="/products">
                      Explore services
                    </a>
                  </article>
                  <article className="pricing-tier-card">
                    <span className="badge">Core ERP Modules</span>
                    <h2>KSh 350 – 590 / mo</h2>
                    <p className="pricing-tier-sub">Full department suites with Python engines</p>
                    <ul>
                      <li>Work (KSh 350), Invoicing &amp; CRM (KSh 390)</li>
                      <li>Sales, Procurement &amp; People (KSh 450)</li>
                      <li>Inventory, POS &amp; Commerce (KSh 490) · Accounting GL (KSh 590)</li>
                    </ul>
                    <a className="secondary-button" href="/apps">
                      Browse 26 apps
                    </a>
                  </article>
                  <article className="pricing-tier-card is-featured">
                    <span className="badge">All-Apps SME Cap</span>
                    <h2>
                      KSh {(WORKSPACE_ALL_APPS_CAP_MINOR / 100).toLocaleString('en-KE')} / mo
                    </h2>
                    <p className="pricing-tier-sub">
                      Whole-workspace maximum (~$15/mo) · Unlimited users
                    </p>
                    <ul>
                      <li>Enable all 26 apps &amp; core services under one predictable ceiling</li>
                      <li>Pay-as-you-go services keep KSh 0 fixed monthly base fees</li>
                      <li>Zero app installation fees · Deactivate anytime</li>
                    </ul>
                    <a className="button" href="/get-started">
                      Create workspace <Icon name="right" />
                    </a>
                  </article>
                </div>

                <div className="pricing-table-section">
                  <span className="eyebrow">Complete schedule · All {serviceCatalog.length} services</span>
                  <h2>Transparent per-service reference rates</h2>
                  <p>
                    Sandbox evaluation never charges your account. Commercial reference rates below
                    apply per workspace with unlimited team members.
                  </p>
                  <div className="table-scroll pricing-table-wrap" tabIndex={0} role="region" aria-label="Service pricing schedule">
                    <table>
                      <thead>
                        <tr>
                          <th scope="col">Service</th>
                          <th scope="col">Tier</th>
                          <th scope="col">Monthly base</th>
                          <th scope="col">Included allowance &amp; overage</th>
                        </tr>
                      </thead>
                      <tbody>
                        {serviceCatalog.map((svc) => {
                          const rate = commercialRateFor(svc.id);
                          const route =
                            serviceEducation[svc.id]?.route || svc.documentation;
                          return (
                            <tr key={svc.id}>
                              <th scope="row">
                                <a href={route}>{svc.name}</a>
                              </th>
                              <td>{rate.tier.replaceAll('_', ' ')}</td>
                              <td>
                                <strong>
                                  KSh {(rate.monthly_minor / 100).toLocaleString('en-KE')}/mo
                                </strong>
                              </td>
                              <td>{rate.summary}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>
            ) : (
              <FeatureSection
                eyebrow="CONNECTED BY DESIGN"
                title="A stronger way to work."
                description={page.description}
                media={publicPageMedia[path] || media.workspace}
              >
                <ul className="feature-points">
                  {page.points.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </FeatureSection>
            )}
            {!guides[path] && <CTA />}
          </>
        ) : (
          <section className="mission">
            <h1>Page not found.</h1>
            <a className="button" href="/">
              Return home
            </a>
          </section>
        )}
      </main>
      <Footer />
    </>
  );
}
