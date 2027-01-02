import { Component, lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { WorkspaceSkeleton } from '../components/Skeleton';

class WorkspaceLoadBoundary extends Component<
  { children: ReactNode; scope: string },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidUpdate(previous: Readonly<{ children: ReactNode; scope: string }>) {
    if (previous.scope !== this.props.scope && this.state.failed) this.setState({ failed: false });
  }
  render() {
    return this.state.failed ? (
      <section className="panel workspace-loading" role="alert">
        <h2>We couldn't open this app</h2>
        <p>Reload the workspace to try again.</p>
        <button className="secondary-button" onClick={() => location.reload()}>
          Reload workspace
        </button>
      </section>
    ) : (
      this.props.children
    );
  }
}

function workspace<P extends object>(load: () => Promise<{ default: ComponentType<P> }>) {
  const Screen = lazy(load);
  return function Workspace(props: P) {
    return (
      <WorkspaceLoadBoundary scope={'scope' in props ? String(props.scope) : ''}>
        <Suspense fallback={<WorkspaceSkeleton label="Opening workspace…" />}>
          <Screen {...props} />
        </Suspense>
      </WorkspaceLoadBoundary>
    );
  };
}
export const CommerceMerchantWorkspace = workspace<
  Parameters<
    (typeof import('../commerce/CommerceMerchantWorkspace'))['CommerceMerchantWorkspace']
  >[0]
>(() =>
  import('../commerce/CommerceMerchantWorkspace').then((m) => ({
    default: m.CommerceMerchantWorkspace,
  })),
);
export const POSAppWorkspace = workspace<
  Parameters<(typeof import('../pos/POSAppWorkspace'))['POSAppWorkspace']>[0]
>(() => import('../pos/POSAppWorkspace').then((m) => ({ default: m.POSAppWorkspace })));
export const ProcurementAppWorkspace = workspace<
  Parameters<(typeof import('./ProcurementAppWorkspace'))['ProcurementAppWorkspace']>[0]
>(() => import('./ProcurementAppWorkspace').then((m) => ({ default: m.ProcurementAppWorkspace })));
export const DocumentsWorkspace = workspace<
  Parameters<(typeof import('./DocumentsWorkspace'))['DocumentsWorkspace']>[0]
>(() => import('./DocumentsWorkspace').then((m) => ({ default: m.DocumentsWorkspace })));
export const PeopleWorkspace = workspace<
  Parameters<(typeof import('./PeopleWorkspace'))['PeopleWorkspace']>[0]
>(() => import('./PeopleWorkspace').then((m) => ({ default: m.PeopleWorkspace })));
export const WorkWorkspace = workspace<
  Parameters<(typeof import('./WorkWorkspace'))['WorkWorkspace']>[0]
>(() => import('./WorkWorkspace').then((m) => ({ default: m.WorkWorkspace })));
export const WorkDiscussions = workspace<
  Parameters<(typeof import('./WorkDiscussions'))['WorkDiscussions']>[0]
>(() => import('./WorkDiscussions').then((m) => ({ default: m.WorkDiscussions })));
export const AccountingAppWorkspace = workspace<
  Parameters<(typeof import('./AccountingAppWorkspace'))['AccountingAppWorkspace']>[0]
>(() => import('./AccountingAppWorkspace').then((m) => ({ default: m.AccountingAppWorkspace })));
export const BusinessIDWorkspace = workspace<
  Parameters<(typeof import('./BusinessIDWorkspace'))['BusinessIDWorkspace']>[0]
>(() => import('./BusinessIDWorkspace').then((m) => ({ default: m.BusinessIDWorkspace })));
export const AutomationsWorkspace = workspace<
  Parameters<(typeof import('./AutomationsWorkspace'))['AutomationsWorkspace']>[0]
>(() => import('./AutomationsWorkspace').then((m) => ({ default: m.AutomationsWorkspace })));
export const CalendarWorkspace = workspace<
  Parameters<(typeof import('./CalendarWorkspace'))['CalendarWorkspace']>[0]
>(() => import('./CalendarWorkspace').then((m) => ({ default: m.CalendarWorkspace })));
export const WebsiteWorkspace = workspace<
  Parameters<(typeof import('./WebsiteWorkspace'))['WebsiteWorkspace']>[0]
>(() => import('./WebsiteWorkspace').then((m) => ({ default: m.WebsiteWorkspace })));
export const SalesAppWorkspace = workspace<
  Parameters<(typeof import('./SalesAppWorkspace'))['SalesAppWorkspace']>[0]
>(() => import('./SalesAppWorkspace').then((m) => ({ default: m.SalesAppWorkspace })));
export const AnalyticsWorkspace = workspace<
  Parameters<(typeof import('./AnalyticsWorkspace'))['AnalyticsWorkspace']>[0]
>(() => import('./AnalyticsWorkspace').then((m) => ({ default: m.AnalyticsWorkspace })));
export const CrmWorkspace = workspace<
  Parameters<(typeof import('./CrmWorkspace'))['CrmWorkspace']>[0]
>(() => import('./CrmWorkspace').then((m) => ({ default: m.CrmWorkspace })));
export const InventoryAppWorkspace = workspace<
  Parameters<(typeof import('./InventoryAppWorkspace'))['InventoryAppWorkspace']>[0]
>(() => import('./InventoryAppWorkspace').then((m) => ({ default: m.InventoryAppWorkspace })));
export const FinanceDashboard = workspace<
  Parameters<(typeof import('./FinanceDashboard'))['FinanceDashboard']>[0]
>(() => import('./FinanceDashboard').then((m) => ({ default: m.FinanceDashboard })));
export const FinanceAppWorkspace = workspace<
  Parameters<(typeof import('./FinanceAppWorkspace'))['FinanceAppWorkspace']>[0]
>(() => import('./FinanceAppWorkspace').then((m) => ({ default: m.FinanceAppWorkspace })));
export const ExtendedAppWorkspace = workspace<
  Parameters<(typeof import('./ExtendedAppWorkspace'))['ExtendedAppWorkspace']>[0]
>(() =>
  import('./ExtendedAppWorkspace').then((m) => ({
    default: m.ExtendedAppWorkspace,
  })),
);
export const PassportWorkspace = workspace<
  Parameters<(typeof import('../trust/PassportWorkspace'))['PassportWorkspace']>[0]
>(() => import('../trust/PassportWorkspace').then((m) => ({ default: m.PassportWorkspace })));
export const DatabaseManagerPanel = workspace<
  Parameters<(typeof import('../accounts/DatabaseManagerPanel'))['DatabaseManagerPanel']>[0]
>(() =>
  import('../accounts/DatabaseManagerPanel').then((m) => ({ default: m.DatabaseManagerPanel })),
);
export const WebhooksConsole = workspace<
  Parameters<(typeof import('../marketplace/WebhooksConsole'))['WebhooksConsole']>[0]
>(() => import('../marketplace/WebhooksConsole').then((m) => ({ default: m.WebhooksConsole })));
export const VerificationConsole = workspace<
  Parameters<(typeof import('../marketplace/VerificationConsole'))['VerificationConsole']>[0]
>(() =>
  import('../marketplace/VerificationConsole').then((m) => ({ default: m.VerificationConsole })),
);
const FloatingAgentScreen = lazy(() =>
  import('../agent/FloatingAgent').then((m) => ({ default: m.FloatingAgent })),
);
export function FloatingAgent(
  props: Parameters<(typeof import('../agent/FloatingAgent'))['FloatingAgent']>[0],
) {
  return (
    <Suspense fallback={null}>
      <FloatingAgentScreen {...props} />
    </Suspense>
  );
}
