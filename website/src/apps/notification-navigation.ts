import { appNavigationEvent } from './AppNavigation';
export const supportedNotificationSections = [
  'Invoices',
  'Payments',
  'Reconciliation',
  'Customers',
  'Orders',
  'Approvals',
  'runs',
  'Automations',
  'followups',
  'replenishment',
  'document_review',
  'document_requests',
  'people_leave',
  'work_task',
  'work_project',
  'calendar',
  'invitations',
  'discussions',
  'Team Chat',
];
export function openNotification(
  target: any,
  navigate: (tab: string) => void,
  openRecord?: (tab: string, id: string) => void,
) {
  if (target.section === 'discussions' || target.section === 'Team Chat') {
    const url = new URL(location.href);
    if (target.record_id) url.searchParams.set('channel', String(target.record_id));
    url.hash = encodeURIComponent('Team Chat');
    history.pushState(null, '', url.pathname + url.search + url.hash);
    dispatchEvent(new Event(appNavigationEvent));
    navigate('Team Chat');
    return;
  }
  if (target.app_id === 'calendar' || ['calendar', 'invitations'].includes(target.section)) {
    const url = new URL(location.href);
    url.searchParams.set('app', 'calendar');
    url.searchParams.set('section', target.section === 'invitations' ? 'invitations' : 'calendar');
    if (target.record_id) url.searchParams.set('event', target.record_id);
    url.hash = 'Apps';
    history.pushState(null, '', url.pathname + url.search + url.hash);
    dispatchEvent(new Event(appNavigationEvent));
    navigate('Apps');
    return;
  }
  if (
    ['document_review', 'document_requests', 'people_leave', 'work_task', 'work_project'].includes(
      target.section,
    )
  ) {
    const url = new URL(location.href);
    const app = target.section.startsWith('document_')
      ? 'documents'
      : target.section === 'people_leave'
        ? 'people'
        : 'work';
    url.searchParams.set('app', app);
    url.searchParams.set(
      'section',
      target.section === 'document_requests'
        ? 'requests'
        : target.section === 'document_review'
          ? 'recent'
          : target.section === 'people_leave'
            ? 'leave'
            : 'board',
    );
    if (target.section === 'document_review' && /^[0-9a-f-]{36}$/i.test(target.record_id || ''))
      url.searchParams.set('document', target.record_id);
    else url.searchParams.delete('document');
    if (
      ['work_task', 'work_project'].includes(target.section) &&
      /^[0-9a-f-]{36}$/i.test(target.record_id || '')
    )
      url.searchParams.set('work_target', target.record_id);
    else url.searchParams.delete('work_target');
    url.hash = 'Apps';
    history.pushState(null, '', url.pathname + url.search + url.hash);
    dispatchEvent(new Event(appNavigationEvent));
    navigate('Apps');
    return;
  }
  if (target.section === 'API Explorer') {
    navigate('API Explorer');
    return;
  }
  if (
    openRecord &&
    target.record_id &&
    ['Invoices', 'Customers', 'Orders'].includes(target.section)
  ) {
    openRecord(target.section, target.record_id);
    return;
  }
  if (['followups', 'replenishment', 'runs'].includes(target.section)) {
    const url = new URL(location.href);
    url.searchParams.set(
      'app',
      target.section === 'followups'
        ? 'crm'
        : target.section === 'replenishment'
          ? 'inventory'
          : 'automations',
    );
    url.searchParams.set('section', target.section);
    url.hash = 'Apps';
    history.pushState(null, '', url.pathname + url.search + url.hash);
    dispatchEvent(new Event(appNavigationEvent));
    navigate('Apps');
    return;
  }
  if (supportedNotificationSections.includes(target.section))
    navigate(target.section === 'Automations' ? 'Automations' : target.section);
}
