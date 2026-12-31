import type { ServicePolicy } from '../marketplace/policy';
export const financeRouteKinds: Record<string, readonly string[]> = {};
export const financePolicies: Record<string, ServicePolicy> = {};
const bind = (kinds: string[], services: string[], routes: string[], meter?: string) => {
  for (const route of routes) {
    const [method, path] = route.split(' '),
      key = method + ' /organizations/:org' + path;
    financeRouteKinds[key] = kinds;
    financePolicies[key] = { services, meter: method === 'POST' ? meter : undefined };
  }
};
const all = ['business', 'personal', 'developer'];
bind(
  all,
  ['customers', 'invoicing', 'orders'],
  [
    'GET /customers/:id/activity',
    'GET /customers/duplicates',
    'GET /customers/export',
    'POST /customers/import',
  ],
);
bind(
  all,
  ['invoicing'],
  ['GET /invoices/:id/finance', 'POST /invoices/:id/credits', 'POST /invoices/:id/remind'],
);
bind(all, [], ['GET /financial-summary']);
bind(
  all,
  ['payments'],
  [
    'POST /payment-requests/:id/cancel',
    'GET /payment-events',
    'POST /payment-events/:id/test-return',
  ],
);
bind(
  ['business', 'developer'],
  ['reconciliation'],
  [
    'POST /payment-events/:id/allocate',
    'GET /reconciliation/:id/candidates',
    'POST /reconciliation/auto-match',
    'POST /reconciliation/:id/resolve',
  ],
);
bind(
  ['business', 'personal'],
  ['cash_flow', 'expenses'],
  ['POST /obligations/:id/fulfill', 'GET /obligations/:id/history', 'GET /cash-flow/overview'],
);
bind(all, ['intelligence'], ['GET /intelligence/deep']);
bind(['business', 'personal'], ['forecasting'], ['POST /forecasts/compare']);

bind(
  all,
  ['payments'],
  [
    'GET /payment-providers',
    'POST /payment-providers/daraja',
    'POST /payment-requests/:id/daraja',
    'GET /payment-attempts',
    'POST /payment-attempts/:id/refresh',
  ],
);

bind(
  all,
  ['payments'],
  [
    'GET /payment-requests',
    'GET /pay/overview',
    'POST /pay/intents',
    'POST /pay/intents/:id/simulate',
    'POST /pay/links',
    'PATCH /pay/links/:id',
    'POST /pay/connectors',
    'PATCH /pay/connectors/:id',
    'DELETE /pay/connectors/:id',
    'POST /pay/routing-rules',
    'DELETE /pay/routing-rules/:id',
    'POST /pay/offerings',
    'DELETE /pay/offerings/:id',
    'POST /pay/entitlements',
    'DELETE /pay/entitlements/:id',
    'GET /pay/customers/:ref/entitlements',
    'POST /pay/renewals',
    'POST /pay/renewals/:id/action',
    'POST /pay/cost-estimate',
    'POST /pay/radar/rules',
    'DELETE /pay/radar/rules/:id',
    'POST /pay/splits',
    'DELETE /pay/splits/:id',
    'POST /pay/disputes',
    'POST /pay/disputes/:id/evidence',
  ],
);
