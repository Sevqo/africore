import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  dbAll,
  dbGet,
  dbRun,
  dbTransaction,
  isPostgres,
  registerTenantDatabaseDsn,
  tenantDatabaseMode,
  unregisterTenantDatabaseDsn,
} from './adapter';
import { audit, fail, type Access } from '../platform/auth';
import { hash, now, seal } from '../platform/crypto';
import { all, change, create } from '../operations/store';
import { createWorkspace } from '../platform/accounts';

export const snapshotCreateInput = z
  .object({
    label: z.string().trim().min(2).max(120).default('Manual backup snapshot'),
    notes: z.string().trim().max(400).default(''),
  })
  .strict();

export const cloneWorkspaceInput = z
  .object({
    name: z.string().trim().min(2).max(100),
    include_products: z.boolean().default(true),
    include_customers: z.boolean().default(false),
    include_apps: z.boolean().default(true),
  })
  .strict();

export const sandboxResetInput = z
  .object({
    confirm_phrase: z.literal('RESET SANDBOX'),
    keep_catalog: z.boolean().default(true),
  })
  .strict();

export const routingConfigInput = z
  .object({
    db_alias: z
      .string()
      .trim()
      .min(3)
      .max(48)
      .regex(/^[a-z0-9][a-z0-9_-]*$/, 'Database alias must be lowercase alphanumeric with hyphens or underscores'),
    backup_retention_days: z.number().int().min(7).max(365).default(30),
    dedicated_dsn: z.string().trim().max(500).nullable().optional(),
  })
  .strict();

function defaultDbAlias(orgId: string): string {
  return `ac_ws_${orgId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 10).toLowerCase()}`;
}

function maskDsnHost(dsn: string): string {
  try {
    const parsed = new URL(dsn);
    return `${parsed.protocol}//***@${parsed.hostname}${parsed.port ? ':' + parsed.port : ''}${parsed.pathname}`;
  } catch {
    return 'configured (masked)';
  }
}

async function countTable(sql: string, params: unknown[]): Promise<number> {
  try {
    const row = await dbGet(sql, params);
    return Number(row?.n || 0);
  } catch {
    return 0;
  }
}

async function estimatePayloadBytes(a: Access): Promise<number> {
  const [r1, r2, r3] = await Promise.all([
    countTable(
      'SELECT COALESCE(SUM(LENGTH(data)), 0) AS n FROM ac_records WHERE org_id=? AND environment=?',
      [a.org, a.environment],
    ),
    countTable(
      'SELECT COALESCE(SUM(LENGTH(data)), 0) AS n FROM ac2_objects WHERE org_id=? AND environment=?',
      [a.org, a.environment],
    ),
    countTable(
      'SELECT COALESCE(SUM(LENGTH(data)), 0) AS n FROM ac_erp_objects WHERE org_id=? AND environment=?',
      [a.org, a.environment],
    ),
  ]);
  return r1 + r2 + r3;
}

export async function getWorkspaceDatabaseOverview(a: Access) {
  const [
    orgRow,
    wsRow,
    configs,
    snapshots,
    recordsCount,
    eventsCount,
    erpCount,
    opsCount,
    trustCount,
    docsCount,
    appsCount,
    servicesCount,
    auditCount,
    payloadBytes,
  ] = await Promise.all([
    dbGet('SELECT id,name,created_at FROM ac_organizations WHERE id=?', [a.org]),
    dbGet('SELECT id,kind,status,created_at FROM ac_workspaces WHERE id=?', [a.org]),
    all(a, 'workspace_db_config'),
    all(a, 'workspace_db_snapshot'),
    countTable('SELECT COUNT(*) AS n FROM ac_records WHERE org_id=? AND environment=?', [a.org, a.environment]),
    countTable('SELECT COUNT(*) AS n FROM ac_events WHERE org_id=? AND environment=?', [a.org, a.environment]),
    countTable('SELECT COUNT(*) AS n FROM ac_erp_objects WHERE org_id=? AND environment=?', [a.org, a.environment]),
    countTable('SELECT COUNT(*) AS n FROM ac2_objects WHERE org_id=? AND environment=?', [a.org, a.environment]),
    countTable('SELECT COUNT(*) AS n FROM ac3_objects WHERE org_id=? AND environment=?', [a.org, a.environment]),
    countTable('SELECT COUNT(*) AS n FROM ac_documents WHERE org_id=? AND environment=?', [a.org, a.environment]),
    countTable("SELECT COUNT(*) AS n FROM ac_app_installations WHERE org_id=? AND environment=? AND status='installed'", [a.org, a.environment]),
    countTable("SELECT COUNT(*) AS n FROM ac_service_entitlements WHERE org_id=? AND environment=? AND status='active'", [a.org, a.environment]),
    countTable('SELECT COUNT(*) AS n FROM ac_audit WHERE org_id=?', [a.org]),
    estimatePayloadBytes(a),
  ]);

  const cfg = configs[0] || null;
  const mode = tenantDatabaseMode(a.org);
  const sortedSnapshots = [...snapshots]
    .sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)))
    .slice(0, 20);

  return {
    workspace_id: a.org,
    workspace_name: orgRow?.name || 'Workspace',
    workspace_kind: wsRow?.kind || 'business',
    environment: a.environment,
    db_alias: cfg?.db_alias || defaultDbAlias(a.org),
    engine: isPostgres ? 'postgresql_neon' : 'sqlite_local',
    isolation_mode: mode,
    isolation_summary:
      mode === 'dedicated_postgres'
        ? 'Dedicated Neon PostgreSQL database pool routed exclusively to this workspace.'
        : mode === 'shared_neon_rls'
          ? 'Shared Neon PostgreSQL with transaction-scoped RLS claims (app.current_org_id & app.current_env) plus service-level tenant isolation.'
          : 'Local SQLite development database with strict workspace/environment scoping.',
    rls_claim_active: isPostgres,
    dedicated_dsn_configured: !!cfg?.dedicated_dsn_masked,
    dedicated_dsn_masked: cfg?.dedicated_dsn_masked || null,
    dedicated_dsn_allowed: process.env.AFRICORE_ALLOW_DEDICATED_TENANT_DSN === 'true',
    backup_retention_days: Number(cfg?.backup_retention_days || 30),
    counts: {
      records: recordsCount,
      financial_events: eventsCount,
      erp_objects: erpCount,
      operations_objects: opsCount,
      trust_objects: trustCount,
      documents: docsCount,
      installed_apps: appsCount,
      active_services: servicesCount,
      audit_entries: auditCount,
      total_scoped_rows:
        recordsCount + eventsCount + erpCount + opsCount + trustCount + docsCount,
    },
    estimated_payload_bytes: payloadBytes,
    snapshots: sortedSnapshots.map((s) => ({
      id: s.id,
      label: s.label,
      notes: s.notes || '',
      checksum_sha256: s.checksum_sha256,
      total_rows: s.total_rows,
      payload_bytes: s.payload_bytes,
      created_by: s.created_by,
      created_at: s.created_at,
    })),
    created_at: orgRow?.created_at || null,
  };
}

async function buildPortableWorkspaceExport(a: Access) {
  const [orgRow, records, products, warehouses, apps, services, opsObjects] = await Promise.all([
    dbGet('SELECT id,name,profile,created_at FROM ac_organizations WHERE id=?', [a.org]),
    dbAll(
      'SELECT id,kind,data,created_at,updated_at FROM ac_records WHERE org_id=? AND environment=? ORDER BY created_at,id LIMIT 5000',
      [a.org, a.environment],
    ),
    dbAll(
      'SELECT id,sku,name,unit,track_inventory,sale_price_minor,purchase_cost_minor,currency,status,created_at FROM ac_products WHERE org_id=? AND environment=? ORDER BY created_at,id LIMIT 2000',
      [a.org, a.environment],
    ).catch(() => []),
    dbAll(
      'SELECT id,code,name,status,created_at FROM ac_warehouses WHERE org_id=? AND environment=? ORDER BY created_at,id LIMIT 200',
      [a.org, a.environment],
    ).catch(() => []),
    dbAll(
      'SELECT app_id,status,version,installed_at FROM ac_app_installations WHERE org_id=? AND environment=? ORDER BY app_id',
      [a.org, a.environment],
    ).catch(() => []),
    dbAll(
      'SELECT service_id,status,version,activated_at FROM ac_service_entitlements WHERE org_id=? AND environment=? ORDER BY service_id',
      [a.org, a.environment],
    ).catch(() => []),
    dbAll(
      "SELECT id,kind,version,data,created_at,updated_at FROM ac2_objects WHERE org_id=? AND environment=? AND kind NOT IN ('workspace_db_config','workspace_db_snapshot','pay_connector') ORDER BY created_at,id LIMIT 5000",
      [a.org, a.environment],
    ).catch(() => []),
  ]);

  const bundle = {
    schema: 'africore.workspace.backup.v1',
    exported_at: now(),
    workspace: {
      id: a.org,
      name: orgRow?.name || 'Workspace',
      environment: a.environment,
      db_alias: defaultDbAlias(a.org),
      profile: orgRow?.profile ? JSON.parse(orgRow.profile) : {},
    },
    counts: {
      records: records.length,
      products: products.length,
      warehouses: warehouses.length,
      apps: apps.length,
      services: services.length,
      operations_objects: opsObjects.length,
    },
    data: {
      apps,
      services,
      warehouses,
      products,
      records: records.map((r: any) => ({
        id: r.id,
        kind: r.kind,
        data: JSON.parse(r.data || '{}'),
        created_at: r.created_at,
        updated_at: r.updated_at,
      })),
      operations_objects: opsObjects.map((o: any) => ({
        id: o.id,
        kind: o.kind,
        version: o.version,
        data: JSON.parse(o.data || '{}'),
        created_at: o.created_at,
        updated_at: o.updated_at,
      })),
    },
    security_notice:
      'Credentials, password hashes, session tokens, private encryption keys, and encrypted PSP secrets are strictly excluded from workspace exports.',
  };

  const serialized = JSON.stringify(bundle);
  const checksum = createHash('sha256').update(serialized).digest('hex');
  return { bundle, serialized, checksum };
}

export async function createWorkspaceSnapshot(a: Access, input: unknown) {
  if (a.api || !['owner', 'admin'].includes(a.role)) {
    fail(403, 'Workspace owner or administrator access required to create database snapshots');
  }
  const d = snapshotCreateInput.parse(input || {});
  const { bundle, serialized, checksum } = await buildPortableWorkspaceExport(a);
  const totalRows =
    bundle.counts.records +
    bundle.counts.products +
    bundle.counts.warehouses +
    bundle.counts.operations_objects;

  const snap = await create(a, 'workspace_db_snapshot', {
    label: d.label,
    notes: d.notes,
    checksum_sha256: checksum,
    total_rows: totalRows,
    payload_bytes: Buffer.byteLength(serialized, 'utf8'),
    counts: bundle.counts,
    created_by: a.actor,
  });
  await audit(a.org, a.actor, 'database.snapshot.created', snap.id);
  return snap;
}

export async function exportWorkspaceBackup(a: Access) {
  if (a.api || !['owner', 'admin'].includes(a.role)) {
    fail(403, 'Workspace owner or administrator access required to export workspace backup');
  }
  const { bundle, checksum } = await buildPortableWorkspaceExport(a);
  await audit(a.org, a.actor, 'database.backup.exported', checksum.slice(0, 16));
  return {
    ...bundle,
    integrity_sha256: checksum,
  };
}

export async function cloneWorkspaceDatabase(a: Access, input: unknown) {
  if (a.api || !['owner', 'admin'].includes(a.role)) {
    fail(403, 'Workspace owner or administrator access required to clone a workspace database');
  }
  const d = cloneWorkspaceInput.parse(input);
  const [orgRow, profileRow, activeServices, installedApps, catalogProducts, customers] =
    await Promise.all([
      dbGet('SELECT name,profile FROM ac_organizations WHERE id=?', [a.org]),
      dbGet('SELECT display_name,currency,timezone FROM ac_profiles WHERE user_id=?', [a.actor]),
      dbAll(
        "SELECT service_id FROM ac_service_entitlements WHERE org_id=? AND environment=? AND status='active'",
        [a.org, a.environment],
      ).catch(() => []),
      d.include_apps
        ? dbAll(
            "SELECT app_id,version FROM ac_app_installations WHERE org_id=? AND environment=? AND status='installed'",
            [a.org, a.environment],
          ).catch(() => [])
        : Promise.resolve([]),
      d.include_products
        ? dbAll(
            "SELECT sku,name,description,unit,track_inventory,sale_price_minor,purchase_cost_minor,currency FROM ac_products WHERE org_id=? AND environment=? AND status='active' LIMIT 500",
            [a.org, a.environment],
          ).catch(() => [])
        : Promise.resolve([]),
      d.include_customers
        ? dbAll(
            "SELECT data FROM ac_records WHERE org_id=? AND environment=? AND kind='customers' LIMIT 500",
            [a.org, a.environment],
          ).catch(() => [])
        : Promise.resolve([]),
    ]);

  let parsedProfile: any = {};
  try {
    parsedProfile = JSON.parse(orgRow?.profile || '{}');
  } catch {
    parsedProfile = {};
  }

  const created = await createWorkspace(a.actor, {
    kind: 'business',
    name: d.name,
    display_name: profileRow?.display_name || parsedProfile.name || 'Workspace Owner',
    currency: parsedProfile.currency || profileRow?.currency || 'KES',
    country: parsedProfile.country || 'KE',
    timezone: parsedProfile.timezone || profileRow?.timezone || 'Africa/Nairobi',
    business_type: parsedProfile.business_type || 'sole_proprietor',
    industry: parsedProfile.industry || '',
    location: parsedProfile.location || '',
    phone: parsedProfile.phone || '',
    services: activeServices.map((s: any) => String(s.service_id)),
  });

  const targetOrg = String(created.id);
  const stamp = now();
  let copiedProducts = 0;
  let copiedCustomers = 0;
  let copiedApps = 0;

  await dbTransaction(async () => {
    for (const app of installedApps as any[]) {
      await dbRun(
        "INSERT INTO ac_app_installations(org_id,environment,app_id,status,version,installed_by,installed_at,updated_at) VALUES (?,'sandbox',?,'installed',?,?,?,?) ON CONFLICT(org_id,environment,app_id) DO NOTHING",
        [targetOrg, app.app_id, Number(app.version || 1), a.actor, stamp, stamp],
      ).catch(() => undefined);
      copiedApps++;
    }
    for (const p of catalogProducts as any[]) {
      await dbRun(
        "INSERT INTO ac_products(id,org_id,environment,sku,name,description,unit,track_inventory,sale_price_minor,purchase_cost_minor,currency,status,created_at,updated_at) VALUES (?,?,'sandbox',?,?,?,?,?,?,?,?,'active',?,?)",
        [
          randomUUID(),
          targetOrg,
          p.sku,
          p.name,
          p.description || '',
          p.unit || 'unit',
          Number(p.track_inventory || 0),
          Number(p.sale_price_minor || 0),
          Number(p.purchase_cost_minor || 0),
          p.currency || parsedProfile.currency || 'KES',
          stamp,
          stamp,
        ],
      ).catch(() => undefined);
      copiedProducts++;
    }
    for (const c of customers as any[]) {
      await dbRun(
        "INSERT INTO ac_records(id,org_id,environment,kind,data,created_at,updated_at) VALUES (?,?,'sandbox','customers',?,?,?)",
        [randomUUID(), targetOrg, c.data, stamp, stamp],
      ).catch(() => undefined);
      copiedCustomers++;
    }
  });

  await Promise.all([
    audit(a.org, a.actor, 'database.workspace.cloned', targetOrg),
    audit(targetOrg, a.actor, 'database.workspace.cloned_from', a.org),
  ]);

  return {
    cloned_workspace_id: targetOrg,
    name: d.name,
    db_alias: defaultDbAlias(targetOrg),
    source_workspace_id: a.org,
    copied: {
      services: activeServices.length,
      apps: copiedApps,
      products: copiedProducts,
      customers: copiedCustomers,
    },
    notice:
      'Cloned workspace starts with clean financial books; historical payment events, invoices, and provider receipts are never duplicated.',
  };
}

export async function resetSandboxWorkspace(a: Access, input: unknown) {
  if (a.api || a.role !== 'owner') {
    fail(403, 'Workspace owner access required to reset sandbox data');
  }
  if (a.environment !== 'sandbox') {
    fail(403, 'Workspace reset is strictly restricted to sandbox environments');
  }
  const d = sandboxResetInput.parse(input);
  let deletedRecords = 0;
  let deletedOps = 0;
  let deletedErp = 0;

  await dbTransaction(async () => {
    const keepKinds = d.keep_catalog
      ? "AND kind NOT IN ('customers','applications')"
      : "AND kind NOT IN ('applications')";
    const r1 = await dbRun(
      `DELETE FROM ac_records WHERE org_id=? AND environment='sandbox' ${keepKinds} AND id NOT IN (SELECT document_id FROM ac_allocations WHERE org_id=? AND environment='sandbox') AND id NOT IN (SELECT document_id FROM ac_allocation_changes WHERE org_id=? AND environment='sandbox')`,
      [a.org, a.org, a.org],
    );
    deletedRecords = r1.changes;

    const r2 = await dbRun(
      "DELETE FROM ac2_objects WHERE org_id=? AND environment='sandbox' AND kind NOT IN ('workspace_db_config','workspace_db_snapshot','notification_preferences','agent_policy')",
      [a.org],
    );
    deletedOps = r2.changes;

    const r3 = await dbRun(
      "DELETE FROM ac_erp_objects WHERE org_id=? AND environment='sandbox'",
      [a.org],
    );
    deletedErp = r3.changes;
  });

  await audit(a.org, a.actor, 'database.sandbox.reset', a.org);
  return {
    reset: true,
    environment: 'sandbox',
    deleted: {
      records: deletedRecords,
      operations_objects: deletedOps,
      erp_objects: deletedErp,
    },
    preserved: ['identity', 'memberships', 'audit_log', 'financial_events', 'apps_and_services'],
  };
}

export async function updateWorkspaceDatabaseRouting(a: Access, input: unknown) {
  if (a.api || a.role !== 'owner') {
    fail(403, 'Workspace owner access required to update database routing');
  }
  const d = routingConfigInput.parse(input);
  let sealedDsn: string | null = null;
  let maskedDsn: string | null = null;
  let dsnHash: string | null = null;

  if (d.dedicated_dsn) {
    if (process.env.AFRICORE_ALLOW_DEDICATED_TENANT_DSN !== 'true') {
      fail(
        403,
        'Dedicated tenant PostgreSQL DSNs require AFRICORE_ALLOW_DEDICATED_TENANT_DSN=true on the server',
      );
    }
    let parsed: URL | null = null;
    try {
      parsed = new URL(d.dedicated_dsn);
    } catch {
      fail(400, 'Dedicated DSN must be a valid PostgreSQL connection URL');
    }
    if (!parsed) throw new Error('Invalid dedicated DSN');
    if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
      fail(400, 'Dedicated DSN must use postgres:// or postgresql://');
    }
    const isLocal = ['localhost', '127.0.0.1'].includes(parsed.hostname);
    if (!isLocal && parsed.searchParams.get('sslmode') !== 'verify-full') {
      fail(400, 'Remote Neon/PostgreSQL DSNs must enforce sslmode=verify-full');
    }
    dsnHash = hash(d.dedicated_dsn);
    sealedDsn = seal(
      d.dedicated_dsn,
      JSON.stringify(['tenant_db_dsn', a.org, a.environment]),
    );
    maskedDsn = maskDsnHost(d.dedicated_dsn);
    registerTenantDatabaseDsn(a.org, d.dedicated_dsn, dsnHash);
  } else if (d.dedicated_dsn === null) {
    unregisterTenantDatabaseDsn(a.org);
  }

  const existing = (await all(a, 'workspace_db_config'))[0];
  const payload = {
    db_alias: d.db_alias,
    backup_retention_days: d.backup_retention_days,
    dedicated_dsn_sealed:
      d.dedicated_dsn === undefined ? existing?.dedicated_dsn_sealed || null : sealedDsn,
    dedicated_dsn_masked:
      d.dedicated_dsn === undefined ? existing?.dedicated_dsn_masked || null : maskedDsn,
    dedicated_dsn_hash:
      d.dedicated_dsn === undefined ? existing?.dedicated_dsn_hash || null : dsnHash,
    updated_by: a.actor,
  };

  const saved = existing
    ? await change(a, existing, payload)
    : await create(a, 'workspace_db_config', payload);
  await audit(a.org, a.actor, 'database.routing.updated', saved.id);

  return {
    id: saved.id,
    db_alias: saved.db_alias,
    backup_retention_days: saved.backup_retention_days,
    isolation_mode: tenantDatabaseMode(a.org),
    dedicated_dsn_configured: !!saved.dedicated_dsn_masked,
    dedicated_dsn_masked: saved.dedicated_dsn_masked || null,
  };
}
