export type WorkspaceKind = 'personal' | 'business' | 'developer';

export const marketTabs = ['My Services', 'Explore Services', 'Usage & Billing'];

export const directAppTabs = [
  'Point of Sale',
  'Commerce',
  'Procurement',
  'Customer Relationships',
  'Products',
  'Inventory',
  'Quotations',
  'Work',
  'Accounting',
  'People',
  'Documents',
];

export const businessNavigationGroups: { label: string; icon: string; items: string[] }[] = [
  {
    label: 'Workspace',
    icon: 'grid',
    items: [
      'Overview',
      'Apps',
      'Team Chat',
      'My Services',
      'Customer Relationships',
      'Products',
      'Inventory',
      'Quotations',
      ...marketTabs,
      'Customers',
      'Orders',
      'Invoices',
      'Payments',
    ],
  },
  {
    label: 'Finance & intelligence',
    icon: 'chart',
    items: [
      'Intelligence',
      'Cash Flow',
      'Expenses',
      'Forecasts',
      'Transactions',
      'Reconciliation',
      'Reports',
      'Assistant',
    ],
  },
  {
    label: 'Operations',
    icon: 'document',
    items: [
      'Automations',
      'Notifications',
      'Approvals',
      'Fulfillment',
      'Protected Payments',
      'Disputes',
    ],
  },
  {
    label: 'Business trust',
    icon: 'shield',
    items: ['Business Passport', 'Risk Review'],
  },
  {
    label: 'Build & connect',
    icon: 'code',
    items: [
      'Connect',
      'Data',
      'Integrations',
      'Developers',
      'Webhooks',
      'Verification APIs',
      'Engineering',
    ],
  },
  { label: 'Administration', icon: 'settings', items: ['Team', 'Settings'] },
];

export const businessTabs = [
  ...new Set([...businessNavigationGroups.flatMap((group) => group.items), ...directAppTabs]),
];

export const personalTabs = [
  'Overview',
  'Notifications',
  ...marketTabs,
  'Assistant',
  'Income',
  'Expenses',
  'Subscriptions',
  'Cash Flow',
  'Calendar',
  'Documents',
  'Website',
  'Invoices',
  'Clients',
  'Payment Records',
  'Intelligence',
  'Forecasts',
  'Reports',
  'Learn',
  'Settings',
];

export const developerTabs = [
  'Overview',
  'Notifications',
  'Products',
  ...marketTabs,
  'Assistant',
  'Data',
  'Automations',
  'Studio',
  'Integrations Hub',
  'My Applications',
  'API Keys',
  'API Explorer',
  'Sandbox',
  'Webhooks',
  'Request Logs',
  'Usage & Limits',
  'API Documentation',
  'SDKs & Examples',
  'Verification APIs',
  'Settings',
  'Support',
];

export const workspaceTabs: Record<WorkspaceKind, string[]> = {
  personal: personalTabs,
  business: businessTabs,
  developer: developerTabs,
};

// App-owned sections stay in the selected app. Independent service navigation
// continues to use the workspace tab registry below.
const appOwnedWorkspaces = new Set([
  'pos',
  'commerce',
  'procurement',
  'documents',
  'people',
  'business_id',
  'accounting',
  'work',
  'finance',
  'crm',
  'inventory',
  'sales',
  'analytics',
  'automations',
  'calendar',
  'website',
  'marketing',
  'support',
  'subscriptions',
  'manufacturing',
  'field_operations',
  'logistics',
  'property_hospitality',
  'knowledge_learning',
  'studio',
  'integrations_hub',
]);

export function appSectionTarget(
  app: { id: string },
  section: string,
  direct: Record<string, string>,
): string {
  return appOwnedWorkspaces.has(app.id) ? 'Apps' : direct[section] || 'Apps';
}

export function appSectionActive(
  app: { id: string },
  section: string,
  tab: string,
  selectedSection: string,
  direct: Record<string, string>,
): boolean {
  if (appOwnedWorkspaces.has(app.id)) return tab === 'Apps' && selectedSection === section;
  return direct[section] ? tab === direct[section] : tab === 'Apps' && selectedSection === section;
}
