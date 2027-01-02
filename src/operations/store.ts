import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { dbAll, dbGet, dbRun, dbTransaction } from '../db';
import { Access, audit, fail } from '../platform/auth';
import { now } from '../platform/crypto';
export const kinds = [
  'forecast_snapshots',
  'replenishment_suggestions',
  'expenses',
  'obligations',
  'recurring_income',
  'personal_budgets',
  'automations',
  'shipments',
  'protected_sales',
  'disputes',
  'connectors',
  'risk_reviews',
  'notification_preferences',
  'crm_configuration',
  'crm_entry_revision',
  'quotation_revision',
  'sales_pricelist',
  'sales_template',
  'agent_policy',
  'agent_provider_config',
  'agent_run',
  'agent_approval',
  'agent_routine',
  'agent_billing_account',
  'agent_credit_ledger',
  'agent_memory',
  'work_channel',
  'work_channel_message',
  'user_avatar',
  'pay_intent',
  'pay_link',
  'pay_radar_rule',
  'pay_split_rule',
  'pay_dispute',
  'pay_connector',
  'pay_offering',
  'pay_entitlement',
  'pay_routing_rule',
  'pay_renewal_recovery',
  'workspace_db_config',
  'workspace_db_snapshot',
  'work_channel_read',
  'work_channel_attachment',
  'work_automation_tasks',
  'calendar_automation_reminders',
  'verification_logs',
] as const;
export type Kind = (typeof kinds)[number];
export interface DomainObject {
  id: string;
  org_id: string;
  environment: string;
  kind: Kind;
  version: number;
  created_at: string;
  updated_at: string;
  [key: string]: any;
}
export const day = (date = new Date()) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
export const addDays = (date: string, n: number) =>
  new Date(Date.parse(date + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
export { minor } from './contracts';
export async function atomic<T>(a: Access, fn: () => Promise<T>): Promise<T> {
  return dbTransaction(async () => {
    await dbRun('UPDATE ac_organizations SET name=name WHERE id=?', [a.org]);
    return fn();
  });
}
function decode(row: any): DomainObject {
  return {
    ...JSON.parse(row.data),
    id: row.id,
    org_id: row.org_id,
    environment: row.environment,
    kind: row.kind,
    version: row.version,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}
export async function list(a: Access, kind: Kind, limit = 100, offset = 0) {
  return (
    await dbAll(
      'SELECT * FROM ac2_objects WHERE org_id=? AND environment=? AND kind=? ORDER BY created_at DESC LIMIT ? OFFSET ?',
      [a.org, a.environment, kind, limit, offset],
    )
  ).map(decode);
}
export async function all(a: Access, kind: Kind) {
  return (
    await dbAll(
      'SELECT * FROM ac2_objects WHERE org_id=? AND environment=? AND kind=? ORDER BY created_at',
      [a.org, a.environment, kind],
    )
  ).map(decode);
}
export async function get(a: Access, id: string, kind?: Kind) {
  const row = await dbGet(
    'SELECT * FROM ac2_objects WHERE id=? AND org_id=? AND environment=?' +
      (kind ? ' AND kind=?' : ''),
    [id, a.org, a.environment, ...(kind ? [kind] : [])],
  );
  if (!row) fail(404, 'Resource not found');
  return decode(row);
}
export async function create(
  a: Access,
  kind: Kind,
  data: Record<string, unknown>,
  id: string = randomUUID(),
): Promise<DomainObject> {
  const stamp = now();
  const payload = JSON.stringify(data);
  await dbRun(
    'INSERT INTO ac2_objects(id,org_id,environment,kind,data,created_at,updated_at) VALUES (?,?,?,?,?,?,?)',
    [id, a.org, a.environment, kind, payload, stamp, stamp],
  );
  await audit(a.org, a.actor, kind + '.created', id);
  return {
    ...JSON.parse(payload),
    id,
    org_id: a.org,
    environment: a.environment,
    kind,
    version: 1,
    created_at: stamp,
    updated_at: stamp,
  };
}
export async function change(
  a: Access,
  object: DomainObject,
  data: Record<string, unknown>,
): Promise<DomainObject> {
  const { id, org_id, environment, kind, version, created_at, updated_at: _prev, ...rest } = object;
  const stamp = now();
  const payload = JSON.stringify({ ...rest, ...data });
  const result = await dbRun(
    'UPDATE ac2_objects SET data=?,version=version+1,updated_at=? WHERE id=? AND org_id=? AND environment=? AND version=?',
    [payload, stamp, id, a.org, a.environment, version],
  );
  if (!result.changes) fail(409, 'Resource changed; reload before retry');
  return {
    ...JSON.parse(payload),
    id,
    org_id,
    environment,
    kind,
    version: Number(version) + 1,
    created_at,
    updated_at: stamp,
  };
}
export async function legacy(a: Access, kind: string) {
  return (
    await dbAll(
      'SELECT id,data,created_at FROM ac_records WHERE org_id=? AND environment=? AND kind=? ORDER BY created_at',
      [a.org, a.environment, kind],
    )
  ).map((r) => ({ ...JSON.parse(r.data), id: r.id, created_at: r.created_at }));
}
export { safeCSV } from '../common/csv-export';
