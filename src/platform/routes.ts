import { serviceSelectionInput, orderedServiceSelection } from '../common/service-selection';
import { createPaymentRequest } from '../finance/payment-requests';
import { financialOperation } from '../finance/service';
import { documentBalance } from '../finance/ledger';
import { checkoutSummary } from '../finance/checkout';
import { trustEvents } from '../trust/contracts';
import { reserveWorkspaceCreation } from './workspace-limits';
import { activate } from '../marketplace/engine';
import { stage2Events } from '../operations/events';
import { personalBudgetSchema, recurringIncomeSchema } from '../operations/contracts';
import {
  all as allObjects,
  atomic as atomicObject,
  change as changeObject,
  create as createObject,
  get as getObject,
} from '../operations/store';
import { nextOccurrence } from '../finance/money';
import { Router } from 'express';
import { randomUUID, createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { dbAll, dbGet, dbRun, dbTransaction } from '../db';
import { isPostgres } from '../db/adapter';
import { access, audit, fail, route, user } from './auth';
import { currencySchema, documentSchema, invitableRoles, roles, totals } from './domain';
import { hash, now, seal, secret } from './crypto';
import {
  deliverWebhooks,
  enqueue,
  processProviderResult,
  record,
  sandboxProvider,
  save,
  update,
} from './payments';
import { isAllowedWebhookTarget } from '../services/webhookService';
import { deriveUsername, getUserAvatarProfiles } from './profile-avatar';
import {
  cloneWorkspaceDatabase,
  createWorkspaceSnapshot,
  exportWorkspaceBackup,
  getWorkspaceDatabaseOverview,
  resetSandboxWorkspace,
  updateWorkspaceDatabaseRouting,
} from '../db/tenant-db';
export const platform = Router();
async function lockTeam(a: { org: string; actor: string; role: string }) {
  await dbGet('SELECT id FROM ac_organizations WHERE id=?' + (isPostgres ? ' FOR UPDATE' : ''), [
    a.org,
  ]);
  const current = await dbGet('SELECT role FROM ac_memberships WHERE org_id=? AND user_id=?', [
    a.org,
    a.actor,
  ]);
  if (!current || !['owner', 'admin'].includes(current.role) || current.role !== a.role)
    fail(403, 'Your team permissions changed; reload current access');
}
platform.get(
  '/organizations/:org/request-logs',
  route(async (req, res) => {
    const a = await access(req, 'admin');
    res.json({
      data: await dbAll(
        'SELECT id,credential_id,method,route,status_code,created_at FROM ac_api_request_logs WHERE org_id=? AND environment=? ORDER BY created_at DESC,id DESC LIMIT 100',
        [a.org, a.environment],
      ),
      coverage:
        'Most recent 100 scoped credential requests; excludes bodies, keys and query strings.',
    });
  }),
);
platform.get(
  '/organizations/:org/personal-income',
  route(async (req, res) => {
    const a = await access(req);
    const w = await dbGet("SELECT id FROM ac_workspaces WHERE id=? AND kind='personal'", [a.org]);
    if (!w) fail(403, 'Personal workspace required');
    res.json({
      data: await dbAll(
        'SELECT * FROM ac_personal_income WHERE workspace_id=? AND environment=? ORDER BY occurred_on DESC,id DESC LIMIT 100',
        [a.org, a.environment],
      ),
      source: 'manually_recorded',
    });
  }),
);
platform.post(
  '/organizations/:org/personal-income',
  route(async (req, res) => {
    const a = await access(req, 'finance');
    if (
      a.api ||
      !(await dbGet("SELECT id FROM ac_workspaces WHERE id=? AND kind='personal'", [a.org]))
    )
      fail(403, 'Personal session required');
    const d = z
      .object({
        description: z.string().trim().min(1).max(300),
        amount_minor: z.number().int().positive().max(100000000000),
        currency: currencySchema,
        occurred_on: z.string().date(),
      })
      .strict()
      .parse(req.body);
    const id = randomUUID();
    await dbTransaction(async () => {
      await dbRun(
        'INSERT INTO ac_personal_income(id,workspace_id,environment,description,amount_minor,currency,occurred_on,created_at,actor) VALUES (?,?,?,?,?,?,?,?,?)',
        [
          id,
          a.org,
          a.environment,
          d.description,
          d.amount_minor,
          d.currency,
          d.occurred_on,
          now(),
          a.actor,
        ],
      );
      await audit(a.org, a.actor, 'personal_income.recorded', id);
    });
    res.status(201).json({ id, ...d, source: 'manually_recorded', provider_verified: false });
  }),
);
const monthlyRecurrenceFactor = (recurrence: string) =>
  recurrence === 'weekly'
    ? 52 / 12
    : recurrence === 'biweekly'
      ? 26 / 12
      : recurrence === 'quarterly'
        ? 1 / 3
        : recurrence === 'yearly'
          ? 1 / 12
          : recurrence === 'once'
            ? 0
            : 1;
platform.get(
  '/organizations/:org/personal-income/recurring',
  route(async (req, res) => {
    const a = await access(req);
    if (!(await dbGet("SELECT id FROM ac_workspaces WHERE id=? AND kind='personal'", [a.org])))
      fail(403, 'Personal workspace required');
    const items = await allObjects(a, 'recurring_income');
    res.json({
      data: items.sort((x, y) => String(x.next_pay_date || '').localeCompare(String(y.next_pay_date || ''))),
      source: 'manually_recorded',
    });
  }),
);
platform.post(
  '/organizations/:org/personal-income/recurring',
  route(async (req, res) => {
    const a = await access(req, 'finance');
    if (
      a.api ||
      !(await dbGet("SELECT id FROM ac_workspaces WHERE id=? AND kind='personal'", [a.org]))
    )
      fail(403, 'Personal session required');
    const d = recurringIncomeSchema.parse(req.body);
    const created = await createObject(a, 'recurring_income', {
      ...d,
      anchor_day: d.anchor_day || Number(d.next_pay_date.slice(8)),
      provenance: 'self_reported',
    });
    res.status(201).json(created);
  }),
);
platform.patch(
  '/organizations/:org/personal-income/recurring/:id',
  route(async (req, res) => {
    const a = await access(req, 'finance');
    if (
      a.api ||
      !(await dbGet("SELECT id FROM ac_workspaces WHERE id=? AND kind='personal'", [a.org]))
    )
      fail(403, 'Personal session required');
    const patch = recurringIncomeSchema.partial().strict().parse(req.body);
    const updated = await atomicObject(a, async () => {
      const current = await getObject(a, String(req.params.id), 'recurring_income');
      return changeObject(a, current, {
        ...patch,
        ...(patch.next_pay_date
          ? { anchor_day: patch.anchor_day || Number(patch.next_pay_date.slice(8)) }
          : {}),
      });
    });
    res.json(updated);
  }),
);
platform.post(
  '/organizations/:org/personal-income/recurring/:id/receive',
  route(async (req, res) => {
    const a = await access(req, 'finance');
    if (
      a.api ||
      !(await dbGet("SELECT id FROM ac_workspaces WHERE id=? AND kind='personal'", [a.org]))
    )
      fail(403, 'Personal session required');
    const body = z
      .object({
        occurred_on: z.string().date().optional(),
        amount_minor: z.number().int().positive().max(100000000000).optional(),
      })
      .strict()
      .parse(req.body || {});
    const result = await atomicObject(a, async () => {
      const plan = await getObject(a, String(req.params.id), 'recurring_income');
      if (plan.status !== 'active') fail(409, 'Only an active recurring income plan can be received');
      const localDay = new Intl.DateTimeFormat('en-CA', {
        timeZone: plan.timezone || 'Africa/Nairobi',
      }).format(new Date());
      const occurredOn = body.occurred_on || (plan.next_pay_date <= localDay ? plan.next_pay_date : localDay);
      if (occurredOn > localDay) fail(400, 'Income cannot be recorded in the future');
      const amountMinor = body.amount_minor ?? Number(plan.amount_minor);
      const incomeId = randomUUID();
      const label = plan.source ? `${plan.description} (${plan.source})` : plan.description;
      await dbRun(
        'INSERT INTO ac_personal_income(id,workspace_id,environment,description,amount_minor,currency,occurred_on,created_at,actor) VALUES (?,?,?,?,?,?,?,?,?)',
        [
          incomeId,
          a.org,
          a.environment,
          label,
          amountMinor,
          plan.currency,
          occurredOn,
          now(),
          a.actor,
        ],
      );
      await audit(a.org, a.actor, 'personal_income.recurring_received', incomeId);
      const next = nextOccurrence(
        plan.next_pay_date,
        plan.recurrence,
        plan.anchor_day || Number(plan.next_pay_date.slice(8)),
      );
      const updated = await changeObject(a, plan, {
        anchor_day: plan.anchor_day || Number(plan.next_pay_date.slice(8)),
        last_received_on: occurredOn,
        ...(next ? { next_pay_date: next } : { status: 'completed' }),
      });
      return {
        income_id: incomeId,
        occurred_on: occurredOn,
        amount_minor: amountMinor,
        currency: plan.currency,
        plan: updated,
      };
    });
    res.status(201).json(result);
  }),
);
platform.get(
  '/organizations/:org/personal-budgets',
  route(async (req, res) => {
    const a = await access(req);
    if (!(await dbGet("SELECT id FROM ac_workspaces WHERE id=? AND kind='personal'", [a.org])))
      fail(403, 'Personal workspace required');
    const budgets = await allObjects(a, 'personal_budgets');
    res.json({ data: budgets });
  }),
);
platform.put(
  '/organizations/:org/personal-budgets',
  route(async (req, res) => {
    const a = await access(req, 'finance');
    if (
      a.api ||
      !(await dbGet("SELECT id FROM ac_workspaces WHERE id=? AND kind='personal'", [a.org]))
    )
      fail(403, 'Personal session required');
    const d = personalBudgetSchema.parse(req.body);
    const saved = await atomicObject(a, async () => {
      const existing = (await allObjects(a, 'personal_budgets')).find(
        (b) => b.category === d.category && b.currency === d.currency,
      );
      if (existing) {
        return changeObject(a, existing, { monthly_limit_minor: d.monthly_limit_minor });
      }
      return createObject(a, 'personal_budgets', d);
    });
    res.json(saved);
  }),
);
platform.get(
  '/organizations/:org/personal-summary',
  route(async (req, res) => {
    const a = await access(req);
    if (!(await dbGet("SELECT id FROM ac_workspaces WHERE id=? AND kind='personal'", [a.org])))
      fail(403, 'Personal workspace required');
    const q = z
      .object({
        currency: currencySchema.default('KES'),
        from: z.string().date().optional(),
        to: z.string().date().optional(),
      })
      .parse(req.query);
    if (q.from && q.to && q.from > q.to) fail(400, 'Invalid date range');
    const within = (date: string) => (!q.from || date >= q.from) && (!q.to || date <= q.to);
    const sum = (values: number[]) =>
      values.reduce((total, n) => {
        if (!Number.isSafeInteger(total + n))
          fail(409, 'Recorded totals exceed the supported range');
        return total + n;
      }, 0);
    const incomes = await dbAll(
      'SELECT * FROM ac_personal_income WHERE workspace_id=? AND environment=? AND currency=?',
      [a.org, a.environment, q.currency],
    );
    const expenseRows = await dbAll(
      "SELECT id,data FROM ac2_objects WHERE org_id=? AND environment=? AND kind='expenses'",
      [a.org, a.environment],
    );
    const expenses = expenseRows.map((r) => JSON.parse(r.data));
    const superseded = new Set(expenses.map((r) => r.supersedes_id).filter(Boolean));
    const manual = sum(
      incomes.filter((r) => within(r.occurred_on)).map((r) => Number(r.amount_minor)),
    );
    const out = sum(
      expenseRows
        .filter((r) => !superseded.has(r.id))
        .map((r) => JSON.parse(r.data))
        .filter(
          (r) => r.status !== 'archived' && r.currency === q.currency && within(r.occurred_on),
        )
        .map((r) => Number(r.amount_minor)),
    );
    const activity = new Map<
      string,
      { date: string; income: number; expenses: number; net: number }
    >();
    for (const [rows, key] of [
      [incomes, 'income'],
      [expenseRows.filter((r) => !superseded.has(r.id)).map((r) => JSON.parse(r.data)), 'expenses'],
    ] as const) {
      for (const row of rows) {
        if (row.status === 'archived' || row.currency !== q.currency || !within(row.occurred_on))
          continue;
        const point = activity.get(row.occurred_on) || {
          date: row.occurred_on,
          income: 0,
          expenses: 0,
          net: 0,
        };
        point[key] = sum([point[key], Number(row.amount_minor)]);
        point.net = point.income - point.expenses;
        activity.set(row.occurred_on, point);
      }
    }
    const invoices = (
      await dbAll(
        "SELECT data FROM ac_records WHERE org_id=? AND environment=? AND kind='invoices'",
        [a.org, a.environment],
      )
    ).map((r) => JSON.parse(r.data));
    const [obligations, recurringIncomes, budgets] = await Promise.all([
      allObjects(a, 'obligations'),
      allObjects(a, 'recurring_income'),
      allObjects(a, 'personal_budgets'),
    ]);
    const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' }).format(
      new Date(),
    );
    const in30Days = new Date(Date.parse(todayStr + 'T00:00:00Z') + 30 * 86400000)
      .toISOString()
      .slice(0, 10);
    const activeObligations = obligations.filter(
      (o) => o.status === 'active' && o.currency === q.currency,
    );
    const activeRecurringIncomes = recurringIncomes.filter(
      (i) => i.status === 'active' && i.currency === q.currency,
    );
    const recurringIncomeMonthly = Math.round(
      activeRecurringIncomes.reduce(
        (acc, item) => acc + Number(item.amount_minor || 0) * monthlyRecurrenceFactor(item.recurrence),
        0,
      ),
    );
    const recurringExpensesMonthly = Math.round(
      activeObligations.reduce(
        (acc, item) => acc + Number(item.amount_minor || 0) * monthlyRecurrenceFactor(item.recurrence),
        0,
      ),
    );
    const effectiveExpenses = expenseRows
      .filter((r) => !superseded.has(r.id))
      .map((r) => JSON.parse(r.data))
      .filter((r) => r.status !== 'archived' && r.currency === q.currency && within(r.occurred_on));
    const budgetByCategory = new Map(
      budgets
        .filter((b) => b.currency === q.currency)
        .map((b) => [String(b.category), Number(b.monthly_limit_minor || 0)]),
    );
    const categoryTotals = new Map<string, number>();
    for (const exp of effectiveExpenses) {
      const cat = String(exp.category || 'other');
      categoryTotals.set(cat, sum([categoryTotals.get(cat) || 0, Number(exp.amount_minor || 0)]));
    }
    for (const cat of budgetByCategory.keys()) {
      if (!categoryTotals.has(cat)) categoryTotals.set(cat, 0);
    }
    const expenseCategoriesSummary = [...categoryTotals.entries()]
      .map(([cat, spent]) => ({
        category: cat,
        amount_minor: spent,
        budget_limit_minor: budgetByCategory.get(cat) ?? null,
        share_bps: out > 0 ? Math.round((spent / out) * 10000) : 0,
      }))
      .sort((x, y) => y.amount_minor - x.amount_minor);
    const upcomingEvents = [
      ...activeRecurringIncomes
        .filter((i) => i.next_pay_date && i.next_pay_date <= in30Days)
        .map((i) => ({
          id: i.id,
          kind: 'income' as const,
          description: i.description,
          counterparty: i.source || '',
          category: i.category || 'salary',
          date: i.next_pay_date,
          amount_minor: Number(i.amount_minor || 0),
          currency: i.currency,
          recurrence: i.recurrence,
          due: i.next_pay_date <= todayStr,
        })),
      ...activeObligations
        .filter((o) => o.next_due_date && o.next_due_date <= in30Days)
        .map((o) => ({
          id: o.id,
          kind: 'expense' as const,
          description: o.description,
          counterparty: o.supplier || '',
          category: o.category || 'subscriptions',
          date: o.next_due_date,
          amount_minor: Number(o.amount_minor || 0),
          currency: o.currency,
          recurrence: o.recurrence,
          due: o.next_due_date <= todayStr,
        })),
    ].sort((x, y) => x.date.localeCompare(y.date));
    res.json({
      currency: q.currency,
      environment: a.environment,
      from: q.from || null,
      to: q.to || null,
      series: [...activity.values()].sort((a, b) => a.date.localeCompare(b.date)),
      manual_income_minor: manual,
      recorded_expenses_minor: out,
      recorded_net_minor: manual - out,
      savings_rate_bps: manual > 0 ? Math.round(((manual - out) / manual) * 10000) : null,
      recurring_income_monthly_minor: recurringIncomeMonthly,
      recurring_expenses_monthly_minor: recurringExpensesMonthly,
      recurring_net_monthly_minor: recurringIncomeMonthly - recurringExpensesMonthly,
      due_subscriptions_count: activeObligations.filter(
        (o) => o.next_due_date && o.next_due_date <= todayStr,
      ).length,
      due_income_count: activeRecurringIncomes.filter(
        (i) => i.next_pay_date && i.next_pay_date <= todayStr,
      ).length,
      expense_categories: expenseCategoriesSummary,
      upcoming_events: upcomingEvents,
      outstanding_invoices_minor: sum(
        invoices
          .filter(
            (r) => r.currency === q.currency && !['draft', 'voided', 'paid'].includes(r.status),
          )
          .map((r) => Math.max(0, r.total_minor - r.paid_minor)),
      ),
      coverage:
        'Manually recorded income and expenses only; net is not a bank balance or profit. Outstanding invoices cover all open dates. Provider payments remain separate payment records.',
    });
  }),
);
const profileSchema = z.object({
  name: z.string().trim().min(2).max(150),
  business_type: z.string().min(2).max(80),
  industry: z.string().max(100),
  country: z.string().length(2).default('KE'),
  location: z.string().max(200),
  currency: currencySchema.default('KES'),
  email: z.string().email(),
  phone: z.string().max(50),
  registration_number: z.string().max(80).optional(),
  tax_id: z.string().max(80).optional(),
  features: z.array(z.string().max(50)).max(20).default([]),
  services: serviceSelectionInput,
});
platform.get(
  '/organizations',
  route(async (req, res) => {
    const u = await user(req);
    res.json({
      data: await dbAll(
        "SELECT o.*,m.role FROM ac_organizations o JOIN ac_memberships m ON o.id=m.org_id LEFT JOIN ac_workspaces w ON w.id=o.id WHERE m.user_id=? AND (w.kind IS NULL OR w.kind='business')",
        [u.id],
      ),
    });
  }),
);
platform.post(
  '/organizations',
  route(async (req, res) => {
    const u = await user(req),
      p = profileSchema.parse(req.body),
      id = randomUUID();
    await dbTransaction(async () => {
      await reserveWorkspaceCreation(u.id);
      await dbRun('INSERT INTO ac_organizations(id,name,profile,created_at) VALUES (?,?,?,?)', [
        id,
        p.name,
        JSON.stringify(p),
        now(),
      ]);
      await dbRun("INSERT INTO ac_memberships(org_id,user_id,role) VALUES (?,?,'owner')", [
        id,
        u.id,
      ]);
      await dbRun(
        "INSERT INTO ac_workspaces(id,kind,status,created_at) VALUES (?,'business','active',?)",
        [id, now()],
      );
      await audit(id, u.id, 'organization.created', id);
      for (const service of orderedServiceSelection(p.services))
        await activate(
          { org: id, actor: u.id, environment: 'sandbox', role: 'owner', api: false },
          service,
        );
    });
    res.status(201).json({ id, ...p, verification_status: 'unverified' });
  }),
);
platform.patch(
  '/organizations/:org',
  route(async (req, res) => {
    const a = await access(req, 'admin'),
      p = profileSchema.parse(req.body);
    await dbTransaction(async () => {
      await dbRun('UPDATE ac_organizations SET name=?,profile=? WHERE id=?', [
        p.name,
        JSON.stringify(p),
        a.org,
      ]);
      await audit(a.org, a.actor, 'organization.updated', a.org);
    });
    res.json(p);
  }),
);
platform.get(
  '/organizations/:org/team',
  route(async (req, res) => {
    const a = await access(req);
    const {
      getWorkspaceMemberOverrides,
      memberAllowedAppIds,
      memberCanUseFloatingAgent,
      resolveWorkspaceUsernames,
      roleDefaultApps,
      DEFAULT_FLOATING_AGENT_ROLES,
    } = await import('./member-access');
    const { appCatalog } = await import('../apps/catalog');
    const { workspaceKind } = await import('../marketplace/engine');
    const { getAgentPolicy } = await import('../agent/engine');

    const [rows, overrides, kind, agentPolicy] = await Promise.all([
      dbAll(
        'SELECT u.id,u.email,m.role,p.display_name FROM ac_memberships m JOIN ac_users u ON u.id=m.user_id LEFT JOIN ac_profiles p ON p.user_id=u.id WHERE m.org_id=? ORDER BY u.email',
        [a.org],
      ),
      getWorkspaceMemberOverrides(a.org),
      workspaceKind(a.org),
      getAgentPolicy(a).catch(() => null),
    ]);
    const avatarMap = await getUserAvatarProfiles(rows.map((r: any) => String(r.id)));
    const agentHandle = agentPolicy?.agent_handle || '';
    const policyFloatingRoles = agentPolicy?.floating_agent_roles || [...DEFAULT_FLOATING_AGENT_ROLES];
    const usernameMap = resolveWorkspaceUsernames(
      rows.map((r: any) => ({
        id: String(r.id),
        email: String(r.email || ''),
        display_name: String(r.display_name || ''),
      })),
      overrides,
      avatarMap,
      agentHandle,
    );
    const availableApps = appCatalog
      .filter((app) => app.kinds.includes(kind))
      .map((app) => ({ id: app.id, name: app.name }));

    res.json({
      data: rows.map((r: any) => {
        const uid = String(r.id);
        const extra = avatarMap.get(uid);
        const ov = overrides.get(uid);
        return {
          ...r,
          avatar_url: extra?.avatar_url || '',
          username: usernameMap.get(uid) || deriveUsername(r.display_name, r.email),
          extra_apps: ov?.extra_apps || [],
          revoked_apps: ov?.revoked_apps || [],
          floating_agent_access: ov?.floating_agent_access || 'default',
          monthly_credit_limit: ov?.monthly_credit_limit ?? null,
          can_use_floating_agent: memberCanUseFloatingAgent(r.role, ov, policyFloatingRoles),
          default_apps: roleDefaultApps(r.role, kind),
          effective_apps: memberAllowedAppIds(r.role, kind, ov),
        };
      }),
      available_apps: availableApps,
      floating_agent_default_roles: policyFloatingRoles,
      agent_handle: agentHandle || null,
      invitations: await dbAll(
        "SELECT i.id,i.email,i.role,i.expires_at,i.accepted_at,(SELECT COUNT(*) FROM ac_audit a WHERE a.resource_id=i.id AND a.org_id=i.org_id AND a.action='invitation.revoked') AS revoked FROM ac_invitations i WHERE i.org_id=? ORDER BY i.expires_at DESC",
        [a.org],
      ),
    });
  }),
);
platform.post(
  '/organizations/:org/invitations',
  route(async (req, res) => {
    const a = await access(req, 'admin');
    if (a.api) fail(403, 'Session required');
    const d = z
        .object({
          email: z
            .string()
            .email()
            .transform((v) => v.toLowerCase()),
          role: z.enum(invitableRoles),
        })
        .parse(req.body),
      token = secret(),
      id = randomUUID();
    await dbTransaction(async () => {
      await lockTeam(a);
      if (
        await dbGet(
          'SELECT u.id FROM ac_users u JOIN ac_memberships m ON m.user_id=u.id WHERE m.org_id=? AND u.email=?',
          [a.org, d.email],
        )
      )
        fail(409, 'This person is already a member');
      if (
        await dbGet(
          'SELECT id FROM ac_invitations WHERE org_id=? AND email=? AND accepted_at IS NULL AND expires_at>?',
          [a.org, d.email, now()],
        )
      )
        fail(409, 'A pending invitation already exists; renew it instead');
      await dbRun(
        'INSERT INTO ac_invitations(id,org_id,email,role,token_hash,expires_at) VALUES (?,?,?,?,?,?)',
        [id, a.org, d.email, d.role, hash(token), new Date(Date.now() + 604800000).toISOString()],
      );
      await audit(a.org, a.actor, 'invitation.created', id);
    });
    res.status(201).json({
      id,
      token,
      message: 'Share this invitation token with the intended member. No email was sent.',
    });
  }),
);
platform.post(
  '/invitations/accept',
  route(async (req, res) => {
    const u = await user(req),
      token = z.string().length(64).parse(req.body.token);
    if (!u.verified) fail(403, 'Verify your email before accepting an invitation');
    await dbTransaction(async () => {
      const row = await dbGet(
        'SELECT * FROM ac_invitations WHERE token_hash=? AND email=? AND accepted_at IS NULL AND expires_at>?' +
          (isPostgres ? ' FOR UPDATE' : ''),
        [hash(token), u.email, now()],
      );
      if (!row) fail(400, 'Invalid invitation');
      const used = await dbRun(
        'UPDATE ac_invitations SET accepted_at=? WHERE id=? AND accepted_at IS NULL',
        [now(), row.id],
      );
      if (!used.changes) fail(409, 'Already accepted');
      await dbRun(
        'INSERT INTO ac_memberships(org_id,user_id,role) VALUES (?,?,?) ON CONFLICT(org_id,user_id) DO NOTHING',
        [row.org_id, u.id, row.role],
      );
      await audit(row.org_id, u.id, 'invitation.accepted', row.id);
      const { autoSyncMembersOnInvitationAccept } = await import('../erp/people-sync');
      await autoSyncMembersOnInvitationAccept(row.org_id, u.id);
    });
    res.json({ accepted: true });
  }),
);
platform.patch(
  '/organizations/:org/team/:member',
  route(async (req, res) => {
    const a = await access(req);
    if (a.api) fail(403, 'Session required');
    const memberId = String(req.params.member);
    const body = z
      .object({
        role: z.enum(roles).optional(),
        username: z.string().trim().max(40).optional(),
        extra_apps: z.array(z.string().trim().min(1).max(60)).max(40).optional(),
        revoked_apps: z.array(z.string().trim().min(1).max(60)).max(40).optional(),
        floating_agent_access: z.enum(['default', 'allow', 'deny']).optional(),
        monthly_credit_limit: z.number().int().min(0).max(100_000).nullable().optional(),
      })
      .strict()
      .parse(req.body || {});

    const isSelfUsernameOnly =
      a.actor === memberId &&
      body.username !== undefined &&
      body.role === undefined &&
      body.extra_apps === undefined &&
      body.revoked_apps === undefined &&
      body.floating_agent_access === undefined &&
      body.monthly_credit_limit === undefined;

    if (!isSelfUsernameOnly && !['owner', 'admin'].includes(a.role)) {
      fail(403, 'Workspace owner or administrator required');
    }
    if (body.role !== undefined && a.actor === memberId) {
      fail(403, 'Cannot change your own role');
    }

    const {
      assertWorkspaceUsernameAvailable,
      memberAllowedAppIds,
      memberCanUseFloatingAgent,
      saveMemberAccessOverride,
      getMemberAccessOverride,
      DEFAULT_FLOATING_AGENT_ROLES,
    } = await import('./member-access');
    const { workspaceKind } = await import('../marketplace/engine');
    const { getAgentPolicy } = await import('../agent/engine');

    const agentPolicy = await getAgentPolicy(a).catch(() => null);
    let validatedUsername: string | undefined;
    if (body.username !== undefined && body.username !== '') {
      validatedUsername = await assertWorkspaceUsernameAvailable(
        a.org,
        memberId,
        body.username,
        agentPolicy?.agent_handle,
      );
    } else if (body.username === '') {
      validatedUsername = '';
    }

    let finalRole = '';
    await dbTransaction(async () => {
      if (isSelfUsernameOnly) {
        await dbGet(
          'SELECT id FROM ac_organizations WHERE id=?' + (isPostgres ? ' FOR UPDATE' : ''),
          [a.org],
        );
      } else {
        await lockTeam(a);
      }
      const target = await dbGet('SELECT role FROM ac_memberships WHERE org_id=? AND user_id=?', [
        a.org,
        memberId,
      ]);
      if (!target) fail(404, 'Member not found');
      finalRole = String(target.role);

      if (body.role !== undefined) {
        if ((target.role === 'owner' || body.role === 'owner') && a.role !== 'owner')
          fail(403, 'Owner permission required');
        await dbRun('UPDATE ac_memberships SET role=? WHERE org_id=? AND user_id=?', [
          body.role,
          a.org,
          memberId,
        ]);
        finalRole = body.role;
        await audit(a.org, a.actor, 'membership.updated', memberId);
      }

      if (
        validatedUsername !== undefined ||
        body.extra_apps !== undefined ||
        body.revoked_apps !== undefined ||
        body.floating_agent_access !== undefined ||
        body.monthly_credit_limit !== undefined
      ) {
        await saveMemberAccessOverride(a.org, memberId, {
          ...(validatedUsername !== undefined ? { username: validatedUsername } : {}),
          ...(body.extra_apps !== undefined ? { extra_apps: body.extra_apps } : {}),
          ...(body.revoked_apps !== undefined ? { revoked_apps: body.revoked_apps } : {}),
          ...(body.floating_agent_access !== undefined
            ? { floating_agent_access: body.floating_agent_access }
            : {}),
          ...(body.monthly_credit_limit !== undefined
            ? { monthly_credit_limit: body.monthly_credit_limit }
            : {}),
        });
        await audit(a.org, a.actor, 'membership.access_updated', memberId);
      }
    });

    const [override, kind] = await Promise.all([
      getMemberAccessOverride(a.org, memberId),
      workspaceKind(a.org),
    ]);
    const policyFloatingRoles = agentPolicy?.floating_agent_roles || [...DEFAULT_FLOATING_AGENT_ROLES];
    res.json({
      role: finalRole,
      username: override.username,
      extra_apps: override.extra_apps,
      revoked_apps: override.revoked_apps,
      floating_agent_access: override.floating_agent_access,
      monthly_credit_limit: override.monthly_credit_limit,
      can_use_floating_agent: memberCanUseFloatingAgent(finalRole, override, policyFloatingRoles),
      effective_apps: memberAllowedAppIds(finalRole, kind, override),
    });
  }),
);
platform.delete(
  '/organizations/:org/team/:member',
  route(async (req, res) => {
    const a = await access(req, 'admin');
    if (a.api) fail(403, 'Session required');
    await dbTransaction(async () => {
      await lockTeam(a);
      const target = await dbGet('SELECT role FROM ac_memberships WHERE org_id=? AND user_id=?', [
        a.org,
        String(req.params.member),
      ]);
      if (!target) fail(404, 'Member not found');
      if (target.role === 'owner') {
        if (a.role !== 'owner') fail(403, 'Owner permission required');
        const owners = await dbGet(
          "SELECT COUNT(*) AS n FROM ac_memberships WHERE org_id=? AND role='owner'",
          [a.org],
        );
        if (Number(owners.n) <= 1) fail(409, 'The last owner cannot be removed');
      }
      await dbRun('DELETE FROM ac_memberships WHERE org_id=? AND user_id=?', [
        a.org,
        String(req.params.member),
      ]);
      await audit(a.org, a.actor, 'membership.removed', String(req.params.member));
      const { archiveEmployeeForRemovedMember } = await import('../erp/people-sync');
      await archiveEmployeeForRemovedMember(a.org, String(req.params.member), a.actor, a.role);
    });
    res.json({ removed: true });
  }),
);
platform.patch(
  '/organizations/:org/invitations/:invitation',
  route(async (req, res) => {
    const a = await access(req, 'admin');
    if (a.api) fail(403, 'Session required');
    const token = secret();
    await dbTransaction(async () => {
      await lockTeam(a);
      const invitation = await dbGet(
        'SELECT * FROM ac_invitations WHERE id=? AND org_id=?' + (isPostgres ? ' FOR UPDATE' : ''),
        [String(req.params.invitation), a.org],
      );
      if (!invitation || invitation.accepted_at)
        fail(409, 'Only an unaccepted invitation can be renewed');
      if (
        await dbGet(
          "SELECT id FROM ac_audit WHERE org_id=? AND resource_id=? AND action='invitation.revoked'",
          [a.org, invitation.id],
        )
      )
        fail(409, 'Create a new invitation after revocation');
      await dbRun('UPDATE ac_invitations SET token_hash=?,expires_at=? WHERE id=? AND org_id=?', [
        hash(token),
        new Date(Date.now() + 604800000).toISOString(),
        invitation.id,
        a.org,
      ]);
      await audit(a.org, a.actor, 'invitation.renewed', invitation.id);
    });
    res.json({
      token,
      message:
        'Invitation renewed. Share the new token with the intended recipient; no email was sent.',
    });
  }),
);
platform.delete(
  '/organizations/:org/invitations/:invitation',
  route(async (req, res) => {
    const a = await access(req, 'admin');
    if (a.api) fail(403, 'Session required');
    await dbTransaction(async () => {
      await lockTeam(a);
      const invitation = await dbGet(
        'SELECT id,accepted_at FROM ac_invitations WHERE id=? AND org_id=?' +
          (isPostgres ? ' FOR UPDATE' : ''),
        [String(req.params.invitation), a.org],
      );
      if (!invitation || invitation.accepted_at)
        fail(409, 'Only an unaccepted invitation can be revoked');
      await dbRun('UPDATE ac_invitations SET expires_at=? WHERE id=? AND org_id=?', [
        now(),
        invitation.id,
        a.org,
      ]);
      await audit(a.org, a.actor, 'invitation.revoked', invitation.id);
    });
    res.json({ revoked: true });
  }),
);
const kinds = [
  'customers',
  'orders',
  'invoices',
  'applications',
  'transactions',
  'integrations',
] as const;
const kindSchema = z.enum(kinds);
platform.get(
  '/organizations/:org/records/:kind',
  route(async (req, res) => {
    const a = await access(req),
      kind = kindSchema.parse(req.params.kind),
      query = z
        .object({
          limit: z.coerce.number().int().min(1).max(100).default(50),
          offset: z.coerce.number().int().min(0).default(0),
          q: z.string().trim().max(200).optional(),
          status: z.string().max(100).optional(),
          currency: kind === 'invoices' ? currencySchema.optional() : z.string().optional(),
          customer_id: kind === 'invoices' ? z.string().uuid().optional() : z.string().optional(),
          issue_from: kind === 'invoices' ? z.string().date().optional() : z.string().optional(),
          issue_to: kind === 'invoices' ? z.string().date().optional() : z.string().optional(),
          due_from: kind === 'invoices' ? z.string().date().optional() : z.string().optional(),
          due_to: kind === 'invoices' ? z.string().date().optional() : z.string().optional(),
        })
        .superRefine((q, ctx) => {
          if (q.issue_from && q.issue_to && q.issue_from > q.issue_to)
            ctx.addIssue({ code: 'custom', message: 'Issue date range is invalid' });
          if (q.due_from && q.due_to && q.due_from > q.due_to)
            ctx.addIssue({ code: 'custom', message: 'Due date range is invalid' });
        })
        .parse(req.query),
      { limit, offset, q, status } = query;
    const predicates = ['org_id=?', 'environment=?', 'kind=?'];
    const params: (string | number)[] = [a.org, a.environment, kind];
    if (q) {
      // Literal substring search: SQL wildcard characters in user text stay literal.
      const fields: Record<string, string[]> = {
        customers: ['name', 'email', 'phone'],
        orders: ['number', 'status', 'customer_id'],
        invoices: ['number', 'status', 'customer_id'],
        transactions: ['reference', 'description', 'provider', 'status'],
        applications: ['name'],
        integrations: ['name', 'provider', 'status'],
      };
      const expressions = [
        'CAST(id AS TEXT)',
        'created_at',
        ...(fields[kind] || []).map((field) =>
          isPostgres
            ? `COALESCE(data::jsonb ->> '${field}','')`
            : `COALESCE(json_extract(data, '$.${field}'),'')`,
        ),
      ];
      const searchTerms = expressions.map(
        (expression) => `LOWER(${expression}) LIKE ? ESCAPE '\\'`,
      );
      const escapedQuery = '%' + q.toLowerCase().replace(/[\\%_]/g, '\\$&') + '%';
      if (kind === 'invoices') {
        const customerId = isPostgres
          ? "ac_records.data::jsonb ->> 'customer_id'"
          : "json_extract(ac_records.data,'$.customer_id')";
        const customerName = isPostgres
          ? "related.data::jsonb ->> 'name'"
          : "json_extract(related.data,'$.name')";
        searchTerms.push(
          `EXISTS (SELECT 1 FROM ac_records related WHERE related.org_id=? AND related.environment=? AND related.kind='customers' AND related.id=${customerId} AND LOWER(COALESCE(${customerName},'')) LIKE ? ESCAPE '\\')`,
        );
        params.push(...expressions.map(() => escapedQuery), a.org, a.environment, escapedQuery);
      } else params.push(...expressions.map(() => escapedQuery));
      predicates.push('(' + searchTerms.join(' OR ') + ')');
    }
    if (kind === 'invoices' && ['outstanding', 'overdue'].includes(status || '')) {
      const statusExpr = isPostgres ? "data::jsonb ->> 'status'" : "json_extract(data,'$.status')";
      predicates.push(statusExpr + " IN ('issued','partially_paid')");
      if (status === 'overdue') {
        const profile = await dbGet('SELECT timezone FROM ac_profiles WHERE user_id=?', [a.actor]);
        const localDay = new Intl.DateTimeFormat('en-CA', {
          timeZone: profile?.timezone || 'Africa/Nairobi',
        }).format(new Date());
        predicates.push(
          (isPostgres ? "data::jsonb ->> 'due_date'" : "json_extract(data,'$.due_date')") + '<?',
        );
        params.push(localDay);
      }
    } else if (status) {
      predicates.push(
        isPostgres ? "(data::jsonb ->> 'status')=?" : "json_extract(data,'$.status')=?",
      );
      params.push(status);
    }
    if (kind === 'invoices') {
      const field = (name: string) =>
        isPostgres ? `data::jsonb ->> '${name}'` : `json_extract(data,'$.${name}')`;
      if (query.currency) {
        predicates.push(field('currency') + '=?');
        params.push(query.currency);
      }
      if (query.customer_id) {
        predicates.push(field('customer_id') + '=?');
        params.push(query.customer_id);
      }
      for (const [key, column, operator] of [
        ['issue_from', 'issue_date', '>='],
        ['issue_to', 'issue_date', '<='],
        ['due_from', 'due_date', '>='],
        ['due_to', 'due_date', '<='],
      ] as const) {
        if (query[key]) {
          predicates.push(field(column) + operator + '?');
          params.push(query[key]!);
        }
      }
    }
    const where = ' WHERE ' + predicates.join(' AND ');
    const count = await dbGet<{ total: number }>(
      'SELECT COUNT(*) AS total FROM ac_records' + where,
      params,
    );
    const rows = await dbAll(
      'SELECT * FROM ac_records' + where + ' ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?',
      [...params, limit, offset],
    );
    const data = rows.map((r) => ({
      ...JSON.parse(r.data),
      id: r.id,
      kind: r.kind,
      created_at: r.created_at,
    }));
    res.json({ data, limit, offset, total: Number(count?.total || 0) });
  }),
);
platform.get(
  '/organizations/:org/records/:kind/:id',
  route(async (req, res) =>
    res.json(
      await record(await access(req), String(req.params.id), kindSchema.parse(req.params.kind)),
    ),
  ),
);
platform.post(
  '/organizations/:org/records/:kind',
  route(async (req, res) => {
    const kind = kindSchema.parse(req.params.kind),
      a = await access(
        req,
        kind === 'applications' || kind === 'integrations'
          ? 'admin'
          : kind === 'invoices' || kind === 'transactions'
            ? 'finance'
            : 'operations',
      );
    let d: any;
    const createRecord = async () => {
      if (kind === 'customers')
        d = z
          .object({
            name: z.string().trim().min(1).max(200),
            type: z.enum(['individual', 'business']).default('individual'),
            email: z.string().email().or(z.literal('')).default(''),
            phone: z.string().max(50).default(''),
            address: z.string().max(1000).default(''),
            notes: z.string().max(3000).default(''),
          })
          .parse(req.body);
      else if (kind === 'orders' || kind === 'invoices') {
        const parsed = documentSchema.parse(req.body);
        const customer = await record(a, parsed.customer_id, 'customers');
        if (customer.status === 'archived') fail(409, 'Select an active customer');
        if (parsed.order_id) {
          if (kind !== 'invoices') fail(400, 'Only invoices may link orders');
          await dbRun('UPDATE ac_organizations SET name=name WHERE id=?', [a.org]);
          const linked = await dbAll(
            "SELECT data FROM ac_records WHERE org_id=? AND environment=? AND kind='invoices'",
            [a.org, a.environment],
          );
          if (
            linked.some(
              (r) =>
                JSON.parse(r.data).order_id === parsed.order_id &&
                JSON.parse(r.data).status !== 'voided',
            )
          )
            fail(409, 'Order already invoiced');
          const order = await record(a, parsed.order_id, 'orders');
          const { all: stage2Objects } = await import('../operations/store');
          if (
            (await stage2Objects(a, 'protected_sales')).some(
              (s) => s.order_id === order.id && !['cancelled', 'expired'].includes(s.state),
            )
          )
            fail(409, 'Protected orders use the protected purchase workflow');
          if (
            order.paid_minor > 0 ||
            order.payment_status !== 'unpaid' ||
            order.fulfillment_status === 'cancelled'
          )
            fail(409, 'Paid or cancelled order cannot be invoiced');
          if (order.total_minor !== totals(parsed).total_minor)
            fail(400, 'Linked invoice must equal the order total');
          if (order.customer_id !== parsed.customer_id || order.currency !== parsed.currency)
            fail(400, 'Order and invoice must share customer and currency');
          await dbRun(
            "UPDATE ac_requests SET status='cancelled' WHERE document_id=? AND org_id=? AND environment=? AND status NOT IN ('paid','cancelled')",
            [parsed.order_id, a.org, a.environment],
          );
        }
        if (parsed.number) {
          await dbRun('UPDATE ac_organizations SET name=name WHERE id=?', [a.org]);
          const existing = await dbAll(
            'SELECT data FROM ac_records WHERE org_id=? AND environment=? AND kind=?',
            [a.org, a.environment, kind],
          );
          if (existing.some((r) => JSON.parse(r.data).reference === parsed.number))
            fail(409, 'Document number already exists');
        }
        d = {
          ...parsed,
          ...totals(parsed),
          reference:
            parsed.number ||
            (kind === 'orders' ? 'ORD' : 'INV') + '-' + randomUUID().slice(0, 12).toUpperCase(),
          status: 'draft',
          paid_minor: 0,
          ...(kind === 'orders'
            ? { fulfillment_status: 'unfulfilled', payment_status: 'unpaid' }
            : {}),
        };
      } else if (kind === 'applications')
        d = z
          .object({
            name: z.string().min(2).max(100),
            description: z.string().max(500).default(''),
          })
          .parse(req.body);
      else if (kind === 'integrations') {
        d = z.object({ provider: z.enum(['csv', 'sandbox', 'africore_pay']) }).parse(req.body);
        d = { ...d, status: 'available', authorization_state: 'sandbox_only' };
      } else fail(405, 'Use the transaction import endpoint');
      const saved = await save(a, kind, d);
      if (kind === 'invoices') await enqueue(a, 'invoice.created', saved);
      return saved;
    };
    const created = req.headers['idempotency-key']
      ? await financialOperation(
          a,
          'records.create:' + kind,
          String(req.headers['idempotency-key']),
          req.body,
          createRecord,
        )
      : await dbTransaction(createRecord);
    res.status(201).json(created);
  }),
);
platform.patch(
  '/organizations/:org/records/:kind/:id',
  route(async (req, res) => {
    const kind = kindSchema.parse(req.params.kind),
      a = await access(
        req,
        kind === 'customers' || kind === 'orders'
          ? 'operations'
          : kind === 'applications' || kind === 'integrations'
            ? 'admin'
            : 'finance',
      );
    const updated = await dbTransaction(async () => {
      await dbRun('UPDATE ac_organizations SET name=name WHERE id=?', [a.org]);
      const d = await record(a, String(req.params.id), kind);
      if (kind === 'orders') {
        const { all: stage2Objects } = await import('../operations/store');
        if (
          (await stage2Objects(a, 'protected_sales')).some(
            (s) => s.order_id === d.id && !['cancelled', 'expired'].includes(s.state),
          )
        )
          fail(409, 'Use the protected purchase and shipment workflows for this order');
      }
      await dbRun('UPDATE ac_records SET updated_at=updated_at WHERE id=? AND org_id=?', [
        d.id,
        a.org,
      ]);
      let result: any;
      if (kind === 'customers')
        result = {
          ...d,
          ...z
            .object({
              status: z.enum(['active', 'archived']).optional(),
              name: z.string().trim().min(1).max(200).optional(),
              email: z.string().email().or(z.literal('')).optional(),
              phone: z.string().max(50).optional(),
              address: z.string().max(1000).optional(),
              notes: z.string().max(3000).optional(),
            })
            .strict()
            .parse(req.body),
        };
      else if (kind === 'orders' && req.body.fulfillment_status) {
        const { all: stage2Objects } = await import('../operations/store');
        if ((await stage2Objects(a, 'shipments')).some((s) => s.order_id === d.id))
          fail(409, 'Use the shipment workflow to preserve evidence provenance');
        const status = z
          .enum(['processing', 'fulfilled', 'cancelled'])
          .parse(req.body.fulfillment_status);
        if (d.fulfillment_status === 'cancelled' || d.fulfillment_status === 'fulfilled')
          fail(409, 'Fulfillment is final');
        result = { ...d, fulfillment_status: status };
        if (status === 'cancelled')
          await dbRun(
            "UPDATE ac_requests SET status='cancelled' WHERE document_id=? AND org_id=? AND environment=? AND status NOT IN ('paid','cancelled')",
            [d.id, a.org, a.environment],
          );
      } else if ((kind === 'invoices' || kind === 'orders') && req.body.items) {
        if (d.status !== 'draft' || d.order_id)
          fail(409, 'Only unlinked draft documents can be edited');
        const parsed = documentSchema.parse({ ...d, ...req.body });
        if (parsed.order_id)
          fail(400, 'Create linked invoices with the explicit creation workflow');
        await record(a, parsed.customer_id, 'customers');
        result = { ...d, ...parsed, ...totals(parsed) };
      } else if (kind === 'invoices' || kind === 'orders') {
        const status = z
          .enum(['issued', 'awaiting_payment', 'voided', 'cancelled'])
          .parse(req.body.status);
        if (
          d.status !== 'draft' &&
          !(
            ['issued', 'awaiting_payment'].includes(d.status) &&
            ['voided', 'cancelled'].includes(status)
          )
        )
          fail(409, 'Invalid document transition');
        if (
          (kind === 'invoices' && !['issued', 'voided'].includes(status)) ||
          (kind === 'orders' && !['awaiting_payment', 'cancelled'].includes(status))
        )
          fail(400, 'Invalid state');
        if (d.paid_minor > 0) fail(409, 'Paid documents require reversal review');
        result = { ...d, status };
        if (['voided', 'cancelled'].includes(status))
          await dbRun(
            "UPDATE ac_requests SET status='cancelled' WHERE document_id=? AND org_id=? AND environment=? AND status NOT IN ('paid','cancelled')",
            [d.id, a.org, a.environment],
          );
      } else fail(405, 'Unsupported update');
      if (kind === 'invoices' && d.status === 'draft' && result.status === 'issued') {
        const customer = await record(a, result.customer_id, 'customers');
        result = {
          ...result,
          customer_snapshot: {
            id: customer.id,
            name: customer.name,
            email: customer.email || '',
            phone: customer.phone || '',
            address: customer.address || '',
          },
        };
      }
      await update(a, d.id, result);
      if (result.status && result.status !== d.status)
        await enqueue(
          a,
          (kind === 'invoices' ? 'invoice.' : 'order.') +
            (result.status === 'awaiting_payment' ? 'confirmed' : result.status),
          { id: d.id },
        );
      await audit(a.org, a.actor, kind + '.updated', d.id);
      return result;
    });
    res.json(updated);
  }),
);
platform.post(
  '/organizations/:org/payment-requests',
  route(async (req, res) => {
    const response = await createPaymentRequest(
      await access(req, 'finance'),
      req.body,
      String(req.headers['idempotency-key'] || ''),
    );
    res.status(response.status).json(response.data);
  }),
);
platform.get(
  '/checkout/:token',
  route(async (req, res) => {
    const token = z.string().length(64).parse(req.params.token),
      r = await dbGet('SELECT * FROM ac_requests WHERE checkout_hash=?', [hash(token)]);
    if (!r) fail(404, 'Checkout not found');
    const org = await dbGet('SELECT name FROM ac_organizations WHERE id=?', [r.org_id]);
    const doc = await dbGet('SELECT data FROM ac_records WHERE id=? AND org_id=?', [
      r.document_id,
      r.org_id,
    ]);
    const d = JSON.parse(doc.data);
    res.json({
      id: r.id,
      merchant: org.name,
      reference: d.reference,
      items: d.items,
      amount_minor: Number(r.amount_minor),
      currency: r.currency,
      environment: r.environment,
      ...(await checkoutSummary(r)),
      methods: r.environment === 'sandbox' ? ['sandbox'] : [],
    });
  }),
);
platform.post(
  '/checkout/:token/pay',
  route(async (req, res) => {
    const outcome = await dbTransaction(async () => {
      const token = z.string().length(64).parse(req.params.token),
        scenario = z
          .enum(['success', 'failed', 'delayed', 'partial', 'duplicate', 'reversed'])
          .parse(req.body.scenario);
      const scope = await dbGet('SELECT org_id FROM ac_requests WHERE checkout_hash=?', [
        hash(token),
      ]);
      if (!scope) fail(404, 'Checkout not found');
      // Serialize the current balance/hold check and local simulation with cash
      // returns and competing payments. No external provider is called here.
      await dbRun('UPDATE ac_organizations SET name=name WHERE id=?', [scope.org_id]);
      const r = await dbGet('SELECT * FROM ac_requests WHERE checkout_hash=?', [hash(token)]);
      if (!r) fail(404, 'Checkout not found');
      if (r.environment !== 'sandbox') fail(503, 'Production checkout disabled');
      if (r.expires_at < now() || ['cancelled', 'expired'].includes(r.status))
        fail(410, 'Payment request closed');
      if (scenario === 'reversed' && r.status !== 'paid')
        fail(409, 'No completed payment to reverse');
      // Another request can settle the same invoice. An older open link must not
      // initiate another collection, while the original receipt replay stays safe.
      if (
        scenario !== 'reversed' &&
        ['pending', 'failed'].includes(r.status) &&
        !(await checkoutSummary(r)).can_pay
      )
        fail(
          409,
          'This document is already settled or no longer accepts payment. Ask the merchant to review its current balance.',
        );
      const result = await sandboxProvider.initiate(r, scenario);
      return processProviderResult(r.id, result);
    });
    res.json(outcome);
  }),
);
platform.post(
  '/callbacks/:provider',
  route(async (req, res) => {
    if (req.params.provider !== 'sandbox')
      fail(503, 'No verified live callback adapter is enabled');
    const key = process.env.AFRICORE_SANDBOX_CALLBACK_SECRET;
    if (!key || key.length < 32) fail(503, 'Sandbox callback signing key is not configured');
    const timestamp = z
      .string()
      .regex(/^\d{10}$/)
      .parse(req.headers['africore-timestamp']);
    if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300)
      fail(401, 'Expired callback signature');
    const signature = z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .parse(req.headers['africore-signature']);
    const expected = createHmac('sha256', key!)
      .update(timestamp + '.' + (req as any).rawBody)
      .digest();
    if (!timingSafeEqual(expected, Buffer.from(signature, 'hex')))
      fail(401, 'Invalid callback signature');
    const d = z
      .object({
        request_id: z.string().uuid(),
        reference: z.string().min(1).max(200),
        status: z.enum(['pending', 'succeeded', 'failed', 'reversed', 'refunded']),
        occurred_at: z.string().datetime().optional(),
        related_reference: z.string().min(1).max(200).optional(),
        amount_minor: z.number().int().positive().max(100000000000),
        currency: currencySchema,
      })
      .parse(req.body);
    const r = await dbGet('SELECT environment FROM ac_requests WHERE id=?', [d.request_id]);
    if (!r || r.environment !== 'sandbox') fail(403, 'Sandbox requests only');
    res.json(await processProviderResult(d.request_id, d));
  }),
);
platform.get(
  '/organizations/:org/payments',
  route(async (req, res) => {
    const a = await access(req);
    res.json({
      data: await dbAll(
        'SELECT id,document_id,amount_minor,currency,status,expires_at,created_at FROM ac_requests WHERE org_id=? AND environment=? ORDER BY created_at DESC LIMIT 100',
        [a.org, a.environment],
      ),
      events: await dbAll(
        'SELECT * FROM ac_events WHERE org_id=? AND environment=? ORDER BY created_at DESC LIMIT 100',
        [a.org, a.environment],
      ),
    });
  }),
);
platform.get(
  '/organizations/:org/reconciliation',
  route(async (req, res) => {
    const a = await access(req);
    res.json({
      allocations: await dbAll(
        'SELECT * FROM ac_effective_allocations WHERE org_id=? AND environment=? ORDER BY created_at DESC LIMIT 100',
        [a.org, a.environment],
      ),
      exceptions: await dbAll(
        'SELECT * FROM ac_exceptions WHERE org_id=? AND environment=? ORDER BY created_at DESC LIMIT 100',
        [a.org, a.environment],
      ),
    });
  }),
);
platform.post(
  '/organizations/:org/reconciliation/:id/review',
  route(async (req, res) => {
    const a = await access(req, 'finance'),
      note = z.string().min(5).max(1000).parse(req.body.note);
    const changed = await dbRun(
      "UPDATE ac_exceptions SET status='reviewed' WHERE id=? AND org_id=? AND environment=?",
      [String(req.params.id), a.org, a.environment],
    );
    if (!changed.changes) fail(404, 'Exception not found');
    await audit(a.org, a.actor, 'reconciliation.reviewed: ' + note, String(req.params.id));
    res.json({
      status: 'reviewed',
      message: 'Review recorded; original provider event and allocation preserved.',
    });
  }),
);
platform.post(
  '/organizations/:org/import',
  route(async (req, res) => {
    const a = await access(req, 'finance'),
      rows = z
        .array(
          z.object({
            external_id: z.string().min(1).max(150),
            amount_minor: z.number().int().positive().max(100000000000),
            currency: currencySchema,
            type: z.enum(['inflow', 'outflow']),
            occurred_at: z.string().datetime(),
            source: z.string().min(1).max(100),
            counterparty: z.string().max(200).default(''),
          }),
        )
        .min(1)
        .max(1000)
        .parse(req.body.rows);
    let imported = 0;
    await dbTransaction(async () => {
      await dbRun('UPDATE ac_organizations SET name=name WHERE id=?', [a.org]);
      for (const r of rows) {
        const id = hash([a.org, a.environment, r.source, r.external_id].join(':'));
        if (await dbGet('SELECT id FROM ac_records WHERE id=?', [id])) continue;
        await save(
          a,
          'transactions',
          {
            ...r,
            provenance: 'merchant_import',
            provider_verified: false,
            imported_at: now(),
            processing_status: 'recorded',
          },
          id,
        );
        imported++;
      }
    });
    res.status(201).json({ imported, duplicates: rows.length - imported });
  }),
);
platform.get(
  '/organizations/:org/report',
  route(async (req, res) => {
    const a = await access(req),
      rows = await dbAll(
        "SELECT * FROM ac_records WHERE org_id=? AND environment=? AND kind IN ('invoices','transactions')",
        [a.org, a.environment],
      );
    const from = z.string().date().optional().parse(req.query.from),
      to = z.string().date().optional().parse(req.query.to),
      currency = currencySchema.default('KES').parse(req.query.currency);
    if (from && to && from > to) fail(400, 'Invalid date range');
    const customer = z.string().uuid().optional().parse(req.query.customer_id);
    const invoices = rows
      .filter((r) => r.kind === 'invoices')
      .map((r) => ({ ...JSON.parse(r.data), id: r.id }))
      .filter(
        (r) =>
          r.currency === currency &&
          (!customer || r.customer_id === customer) &&
          (!from || r.issue_date >= from) &&
          (!to || r.issue_date <= to),
      );
    const events = await dbAll(
      "SELECT e.*,COALESCE(d.provider_reference,e.provider_ref) AS provider_ref FROM ac_financial_events e LEFT JOIN ac_payment_event_details d ON d.event_id=e.id WHERE e.org_id=? AND e.environment=? AND e.status='succeeded' AND e.currency=?",
      [a.org, a.environment, currency],
    );
    const { financialSnapshot } = await import('../operations/intelligence');
    const snapshot = await financialSnapshot(a, {
      currency,
      range: 'all',
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
    });
    const selectedEvents = events.filter(
      (e) =>
        (!from || e.created_at.slice(0, 10) >= from) && (!to || e.created_at.slice(0, 10) <= to),
    );
    const open = invoices.filter((i) => !['draft', 'voided'].includes(i.status));
    const aging = {
      current: 0,
      days_1_30: 0,
      days_31_60: 0,
      days_61_90: 0,
      days_over_90: 0,
    };
    for (const i of open) {
      const days = Math.floor((Date.now() - Date.parse(i.due_date)) / 86400000),
        key =
          days <= 0
            ? 'current'
            : days <= 30
              ? 'days_1_30'
              : days <= 60
                ? 'days_31_60'
                : days <= 90
                  ? 'days_61_90'
                  : 'days_over_90';
      aging[key] += Math.max(0, i.total_minor - i.paid_minor - (i.credited_minor || 0));
    }
    const imported = rows
      .filter((r) => r.kind === 'transactions')
      .map((r) => JSON.parse(r.data))
      .filter(
        (r) =>
          r.currency === currency &&
          (!from || r.occurred_at.slice(0, 10) >= from) &&
          (!to || r.occurred_at.slice(0, 10) <= to),
      );
    const outflows = imported
        .filter((r) => r.type === 'outflow')
        .reduce((s, r) => s + r.amount_minor, 0),
      inflows = selectedEvents.reduce((s, r) => s + Number(r.amount_minor), 0);
    const report = {
      currency,
      environment: a.environment,
      confirmed_inflows_minor: snapshot.totals.confirmed_inflows_minor,
      recorded_outflows_minor: snapshot.totals.recorded_outflows_minor,
      net_recorded_movement_minor: snapshot.totals.net_movement_minor,
      outstanding_minor: open.reduce(
        (s, i) => s + Math.max(0, i.total_minor - i.paid_minor - (i.credited_minor || 0)),
        0,
      ),
      overdue_minor: open
        .filter((i) => i.due_date < now().slice(0, 10))
        .reduce(
          (s, i) => s + Math.max(0, i.total_minor - i.paid_minor - (i.credited_minor || 0)),
          0,
        ),
      aging,
      invoices,
      events: selectedEvents,
      methodology:
        'Confirmed provider events and merchant-recorded outflows. Not profit, custody balances or complete bank cash flow. Currency buckets never combined. Customer filter applies to receivables only.',
    };
    if (req.query.format === 'csv') {
      const cell = (v: any) =>
        '"' +
        String(v ?? '')
          .replace(/^[=+@\-\t\r]/, "'")
          .replace(/"/g, '""') +
        '"';
      res
        .type('text/csv')
        .attachment('africore-receivables.csv')
        .send(
          [
            'reference,customer_id,currency,total_minor,paid_minor,due_date,status',
            ...invoices.map((i) =>
              [
                i.reference,
                i.customer_id,
                i.currency,
                i.total_minor,
                i.paid_minor,
                i.due_date,
                i.status,
              ]
                .map(cell)
                .join(','),
            ),
          ].join('\r\n'),
        );
      return;
    }
    res.json(report);
  }),
);
platform.post(
  '/organizations/:org/credentials',
  route(async (req, res) => {
    const a = await access(req, 'admin');
    if (a.api) fail(403, 'Session required');
    const d = z
      .object({
        application_id: z.string().uuid(),
        scopes: z.array(z.enum(['read', 'finance', 'operations'])).min(1),
      })
      .parse(req.body);
    await record(a, d.application_id, 'applications');
    const value = 'ac_' + secret(),
      id = randomUUID();
    await dbRun(
      'INSERT INTO ac_credentials(id,org_id,application_id,environment,key_hash,scopes,created_at) VALUES (?,?,?,?,?,?,?)',
      [id, a.org, d.application_id, a.environment, hash(value), JSON.stringify(d.scopes), now()],
    );
    await audit(a.org, a.actor, 'credential.created', id);
    res.status(201).json({ id, key: value, display_once: true });
  }),
);
platform.get(
  '/organizations/:org/credentials',
  route(async (req, res) => {
    const a = await access(req, 'admin');
    res.json({
      data: await dbAll(
        'SELECT id,application_id,environment,scopes,created_at,revoked_at FROM ac_credentials WHERE org_id=? AND environment=?',
        [a.org, a.environment],
      ),
    });
  }),
);
platform.delete(
  '/organizations/:org/credentials/:id',
  route(async (req, res) => {
    const a = await access(req, 'admin');
    const changed = await dbRun(
      'UPDATE ac_credentials SET revoked_at=? WHERE id=? AND org_id=? AND environment=?',
      [now(), String(req.params.id), a.org, a.environment],
    );
    if (!changed.changes) fail(404, 'Credential not found');
    await audit(a.org, a.actor, 'credential.revoked', String(req.params.id));
    res.json({ revoked: true });
  }),
);
const subscriptions = [
  ...stage2Events,
  ...trustEvents,
  'invoice.created',
  'invoice.issued',
  'invoice.paid',
  'payment.pending',
  'payment.succeeded',
  'payment.failed',
  'reconciliation.exception_created',
] as const;
platform.post(
  '/organizations/:org/webhooks',
  route(async (req, res) => {
    const a = await access(req, 'admin'),
      d = z
        .object({
          url: z.string().url(),
          subscriptions: z.array(z.enum(subscriptions)).min(1),
        })
        .parse(req.body);
    if (!isAllowedWebhookTarget(d.url)) fail(400, 'HTTPS public webhook target required');
    const value = secret(),
      id = randomUUID();
    await dbRun(
      'INSERT INTO ac_endpoints(id,org_id,environment,url,secret,subscriptions,created_at) VALUES (?,?,?,?,?,?,?)',
      [
        id,
        a.org,
        a.environment,
        d.url,
        seal(value, JSON.stringify(['endpoint', a.org, a.environment, id])),
        JSON.stringify(d.subscriptions),
        now(),
      ],
    );
    await audit(a.org, a.actor, 'webhook.created', id);
    res.status(201).json({ id, secret: value, display_once: true });
  }),
);
platform.get(
  '/organizations/:org/webhooks',
  route(async (req, res) => {
    const a = await access(req, 'admin');
    res.json({
      data: await dbAll(
        'SELECT id,url,environment,subscriptions,created_at FROM ac_endpoints WHERE org_id=? AND environment=?',
        [a.org, a.environment],
      ),
      deliveries: await dbAll(
        'SELECT d.id,d.endpoint_id,d.event_type,d.payload,d.attempts,d.status,d.last_error,d.created_at FROM ac_deliveries d JOIN ac_endpoints e ON e.id=d.endpoint_id WHERE d.org_id=? AND e.environment=? ORDER BY d.created_at DESC LIMIT 100',
        [a.org, a.environment],
      ),
      available_events: [...subscriptions],
    });
  }),
);
platform.patch(
  '/organizations/:org/webhooks/:id',
  route(async (req, res) => {
    const a = await access(req, 'admin'),
      d = z
        .object({
          url: z.string().url().optional(),
          subscriptions: z.array(z.enum(subscriptions)).min(1).optional(),
        })
        .strict()
        .parse(req.body);
    const id = String(req.params.id);
    const existing = await dbGet(
      'SELECT * FROM ac_endpoints WHERE id=? AND org_id=? AND environment=?',
      [id, a.org, a.environment],
    );
    if (!existing) fail(404, 'Endpoint not found');
    const nextUrl = d.url || existing.url;
    if (d.url && !isAllowedWebhookTarget(d.url)) fail(400, 'HTTPS public webhook target required');
    const nextSubs = d.subscriptions ? JSON.stringify(d.subscriptions) : existing.subscriptions;
    await dbRun(
      'UPDATE ac_endpoints SET url=?,subscriptions=? WHERE id=? AND org_id=? AND environment=?',
      [nextUrl, nextSubs, id, a.org, a.environment],
    );
    await audit(a.org, a.actor, 'webhook.updated', id);
    res.json({ id, url: nextUrl, subscriptions: JSON.parse(nextSubs) });
  }),
);
platform.delete(
  '/organizations/:org/webhooks/:id',
  route(async (req, res) => {
    const a = await access(req, 'admin'),
      id = String(req.params.id);
    const existing = await dbGet(
      'SELECT id FROM ac_endpoints WHERE id=? AND org_id=? AND environment=?',
      [id, a.org, a.environment],
    );
    if (!existing) fail(404, 'Endpoint not found');
    await dbRun('DELETE FROM ac_deliveries WHERE endpoint_id=? AND org_id=?', [id, a.org]);
    await dbRun('DELETE FROM ac_endpoints WHERE id=? AND org_id=? AND environment=?', [
      id,
      a.org,
      a.environment,
    ]);
    await audit(a.org, a.actor, 'webhook.deleted', id);
    res.json({ deleted: true, id });
  }),
);
platform.post(
  '/organizations/:org/webhooks/:id/test',
  route(async (req, res) => {
    const a = await access(req, 'admin'),
      id = String(req.params.id);
    const ep = await dbGet(
      'SELECT * FROM ac_endpoints WHERE id=? AND org_id=? AND environment=?',
      [id, a.org, a.environment],
    );
    if (!ep) fail(404, 'Endpoint not found');
    const deliveryId = randomUUID();
    const payloadObj = {
      id: deliveryId,
      type: 'webhook.test',
      organization_id: a.org,
      environment: a.environment,
      sent_at: now(),
      data: { message: 'AfriCore signed webhook test ping' },
    };
    await dbRun(
      'INSERT INTO ac_deliveries(id,org_id,endpoint_id,event_type,payload,attempts,status,next_at,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      [deliveryId, a.org, id, 'webhook.test', JSON.stringify(payloadObj), 0, 'pending', now(), now()],
    );
    const processed = await deliverWebhooks(a.org, undefined, undefined, a.environment);
    const latest = await dbGet('SELECT status,attempts,last_error FROM ac_deliveries WHERE id=?', [
      deliveryId,
    ]);
    await audit(a.org, a.actor, 'webhook.tested', id);
    res.json({
      delivery_id: deliveryId,
      endpoint_id: id,
      payload: payloadObj,
      delivery_status: latest?.status || 'pending',
      last_error: latest?.last_error || null,
      processed,
    });
  }),
);
platform.post(
  '/organizations/:org/webhooks/process',
  route(async (req, res) => {
    const a = await access(req, 'admin');
    res.json(await deliverWebhooks(a.org, undefined, undefined, a.environment));
  }),
);
platform.post(
  '/organizations/:org/webhooks/:id/rotate',
  route(async (req, res) => {
    const a = await access(req, 'admin'),
      value = secret();
    const change = await dbRun(
      'UPDATE ac_endpoints SET secret=? WHERE id=? AND org_id=? AND environment=?',
      [
        seal(value, JSON.stringify(['endpoint', a.org, a.environment, String(req.params.id)])),
        String(req.params.id),
        a.org,
        a.environment,
      ],
    );
    if (!change.changes) fail(404, 'Endpoint not found');
    await audit(a.org, a.actor, 'webhook.rotated', String(req.params.id));
    res.json({ secret: value, display_once: true });
  }),
);
platform.post(
  '/organizations/:org/deliveries/:id/replay',
  route(async (req, res) => {
    const a = await access(req, 'admin');
    const change = await dbRun(
      "UPDATE ac_deliveries SET status='pending',attempts=0,next_at=? WHERE id=? AND org_id=? AND endpoint_id IN (SELECT id FROM ac_endpoints WHERE org_id=? AND environment=?)",
      [now(), String(req.params.id), a.org, a.org, a.environment],
    );
    if (!change.changes) fail(404, 'Delivery not found');
    await audit(a.org, a.actor, 'delivery.replayed', String(req.params.id));
    res.json({ queued: true });
  }),
);
platform.get(
  '/organizations/:org/audit',
  route(async (req, res) => {
    const a = await access(req, 'admin');
    res.json({
      data: await dbAll(
        'SELECT * FROM ac_audit WHERE org_id=? ORDER BY created_at DESC LIMIT 100',
        [a.org],
      ),
    });
  }),
);
platform.get(
  '/organizations/:org/database/overview',
  route(async (req, res) => {
    const a = await access(req, 'read');
    res.json(await getWorkspaceDatabaseOverview(a));
  }),
);
platform.post(
  '/organizations/:org/database/snapshots',
  route(async (req, res) => {
    const a = await access(req, 'admin');
    res.status(201).json(await createWorkspaceSnapshot(a, req.body));
  }),
);
platform.get(
  '/organizations/:org/database/export',
  route(async (req, res) => {
    const a = await access(req, 'admin');
    res.json(await exportWorkspaceBackup(a));
  }),
);
platform.post(
  '/organizations/:org/database/clone',
  route(async (req, res) => {
    const a = await access(req, 'admin');
    res.status(201).json(await cloneWorkspaceDatabase(a, req.body));
  }),
);
platform.post(
  '/organizations/:org/database/sandbox-reset',
  route(async (req, res) => {
    const a = await access(req, 'admin');
    res.json(await resetSandboxWorkspace(a, req.body));
  }),
);
platform.put(
  '/organizations/:org/database/routing',
  route(async (req, res) => {
    const a = await access(req, 'admin');
    res.json(await updateWorkspaceDatabaseRouting(a, req.body));
  }),
);
platform.get(
  '/internal',
  route(async (req, res) => {
    const u = await user(req);
    const allowed = (process.env.AFRICORE_ENGINEERING_EMAILS || '')
      .split(',')
      .map((e) => e.trim().toLowerCase());
    if (!u.verified || !allowed.includes(u.email)) fail(403, 'Engineering access required');
    res.json({
      trailhead: {
        documents: [
          'ARCHITECTURE',
          'DATABASE',
          'SECURITY',
          'PAYMENTS',
          'DEPLOYMENT',
          'IMPLEMENTATION_STATUS',
        ],
        search: '/docs',
      },
      compass: {
        source: 'GitHub',
        milestones: ['Phase 1 foundation', 'Phase 2 sandbox pilot'],
      },
      orbit: { metrics: '/v1/metrics', access: 'operator credential required' },
      kai: {
        status: 'not_configured',
        mode: 'read_only',
        message: 'No model provider configured; approved documentation only.',
      },
    });
  }),
);
