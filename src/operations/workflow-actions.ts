import { z } from 'zod';
import { dbAll, dbGet, dbRun } from '../db/adapter';
import { type Access, fail } from '../platform/auth';
import { requireServices } from '../marketplace/engine';
import { record } from '../platform/payments';
import { product, stockBalance } from '../inventory/service';
import { create } from './store';
import { createCrmEntry } from './crm';
import { workflowAction } from './contracts';
import { insert as insertErp, decode as decodeErp } from '../erp/store';
export async function executeBusinessWorkflow(a: Access, w: any, run: any, chosenAction?: string) {
  const event = await dbGet('SELECT * FROM ac2_events WHERE id=? AND org_id=? AND environment=?', [
    run.trigger_key,
    a.org,
    a.environment,
  ]);
  if (!event) fail(409, 'Workflow source event is unavailable');
  const payload = z
    .object({ id: z.string().uuid() })
    .passthrough()
    .parse(JSON.parse(event.payload));
  const action = chosenAction || workflowAction(w.template);
  if (action === 'create_crm_follow_up') {
    await requireServices(a, ['crm']);
    let customerId: string | null = payload.id, parentEntryId: string | null = null;
    if (event.event_type === 'crm.stage_changed') {
      const row = await dbGet(
        'SELECT data,status FROM ac_crm_entries WHERE id=? AND org_id=? AND environment=?',
        [payload.id, a.org, a.environment],
      );
      if (
        !row ||
        ['archived', 'cancelled'].includes(row.status) ||
        JSON.parse(row.data).stage !== JSON.parse(event.payload).stage
      )
        return { action, skipped: true, reason: 'source_changed', completed_units: 0 };
      const source = JSON.parse(row.data);
      customerId = source.customer_id || null;
      parentEntryId = payload.id;
    } else if (event.event_type === 'invoice.issued') {
      await requireServices(a, ['invoicing']);
      const invoice = await record(a, payload.id, 'invoices');
      if (['draft', 'voided'].includes(invoice.status))
        return { action, skipped: true, reason: 'source_changed', completed_units: 0 };
      customerId = invoice.customer_id;
    } else if (event.event_type !== 'customer.created') fail(409, 'Unexpected workflow event');
    if (customerId) {
      const customer = await record(a, customerId, 'customers');
      if (customer.status === 'archived')
        return { action, skipped: true, reason: 'customer_archived', completed_units: 0 };
    }
    const entry = await createCrmEntry(
      a,
      {
        kind: 'follow_up',
        customer_id: customerId,
        parent_entry_id: parentEntryId,
        title: w.name + (parentEntryId ? ' · CRM follow-up' : ' · customer onboarding'),
        notes: 'Created by a reviewed supported workflow. No customer message was sent.',
        assigned_to: a.actor,
        due_at: new Date(
          Date.parse(run.created_at) + w.conditions.days_before_due * 86400000,
        ).toISOString(),
      },
      'workflow:' + run.id,
      run.id,
    );
    return { action, resource_id: entry.id, completed_units: 1, external_messages_sent: 0 };
  }
  if (action === 'replenishment_suggestion') {
    if (event.event_type !== 'inventory.reorder_needed') fail(409, 'Unexpected workflow event');
    await requireServices(a, ['inventory']);
    const prior = await dbGet(
      "SELECT id FROM ac2_objects WHERE id=? AND org_id=? AND environment=? AND kind='replenishment_suggestions'",
      [run.id, a.org, a.environment],
    );
    if (prior)
      return {
        action,
        resource_id: prior.id,
        completed_units: 1,
        supplier_orders_created: 0,
        external_messages_sent: 0,
        replayed: true,
      };
    const p = await product(a, payload.id),
      balance = await stockBalance(a, p.id);
    if (
      !p.track_inventory ||
      p.status !== 'active' ||
      balance.available_milli > p.reorder_point_milli
    )
      return { action, skipped: true, reason: 'stock_recovered', completed_units: 0 };
    const raw = Math.min(1e12, Math.max(0, p.reorder_point_milli * 2 - balance.forecasted_milli)),
      suggested = ['unit', 'box'].includes(p.unit) ? Math.ceil(raw / 1000) * 1000 : raw;
    if (!suggested)
      return {
        action,
        skipped: true,
        reason: p.reorder_point_milli
          ? 'incoming_covers_reorder_target'
          : 'reorder_target_not_configured',
        completed_units: 0,
      };
    const suggestion = await create(
      a,
      'replenishment_suggestions',
      {
        product_id: p.id,
        product_name: p.name,
        sku: p.sku,
        source_run_id: run.id,
        status: 'open',
        available_milli: balance.available_milli,
        reorder_point_milli: p.reorder_point_milli,
        suggested_quantity_milli: suggested,
        incoming_milli: balance.incoming_milli,
        rule: 'Twice the configured reorder point less available stock and planned incoming quantities; unit/box quantities round up to whole units',
        unit: p.unit,
        policy:
          'Review suggestion only; no purchase order, supplier message or payment is authorized.',
      },
      run.id,
    );
    return {
      action,
      resource_id: suggestion.id,
      completed_units: 1,
      supplier_orders_created: 0,
      external_messages_sent: 0,
    };
  }
  if (action === 'create_work_task') {
    const dueIso = new Date(
      Date.parse(run.created_at) + Math.max(1, w.conditions?.days_before_due || 1) * 86400000,
    ).toISOString();
    const priority =
      event.event_type.includes('failed') || event.event_type.includes('review') ? 'high' : 'medium';
    const taskTitle = `${w.name} · ${event.event_type}`;
    // Also create a real canonical Work task inside "Automated Workflows" project so Work boards display it
    let canonicalTaskId: string | null = null;
    try {
      const projRows = await dbAll(
        "SELECT * FROM ac_erp_objects WHERE org_id=? AND environment=? AND kind='work_project' ORDER BY created_at LIMIT 50",
        [a.org, a.environment],
      );
      let autoProj = projRows
        .map((r) => decodeErp(a, r))
        .find((p) => String(p.data?.name || '').toLowerCase() === 'automated workflows');
      if (!autoProj) {
        const members = await dbAll('SELECT user_id, role FROM ac_memberships WHERE org_id=?', [a.org]);
        const projectMembers = members.map((m: any) => ({
          user_id: String(m.user_id),
          permission: ['owner', 'admin'].includes(String(m.role)) ? 'manage' : 'edit',
        }));
        autoProj = await insertErp(
          a,
          'work_project',
          {
            name: 'Automated Workflows',
            description: 'Tasks generated automatically by reviewed AfriCore Automations rules.',
            stages: ['backlog', 'in_progress', 'review', 'done'],
            members: projectMembers,
          },
          { status: 'active' },
        );
        for (const m of projectMembers) {
          await dbRun(
            'INSERT INTO ac_erp_grants(org_id,environment,resource_id,user_id,permission) VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING',
            [a.org, a.environment, autoProj.id, m.user_id, m.permission],
          ).catch(() => undefined);
        }
      }
      const createdWorkTask = await insertErp(
        a,
        'work_task',
        {
          title: taskTitle,
          description: `Generated by automation "${w.name}" from event ${event.event_type}.`,
          stage: 'backlog',
          priority,
          assignee_id: a.actor,
          source_event_id: event.id,
          source_run_id: run.id,
        },
        {
          root: autoProj.id,
          status: 'open',
          stage: 'backlog',
          due: dueIso.slice(0, 10),
        },
      );
      canonicalTaskId = createdWorkTask.id;
    } catch {
      // Keep automation log resilient even if ERP store is unavailable
    }
    const task = await create(
      a,
      'work_automation_tasks',
      {
        title: taskTitle,
        canonical_work_task_id: canonicalTaskId,
        source_event_id: event.id,
        source_event_type: event.event_type,
        source_run_id: run.id,
        resource_id: payload.id,
        priority,
        status: 'open',
        assigned_to: a.actor,
        due_at: dueIso,
      },
      run.id,
    );
    return {
      action,
      resource_id: canonicalTaskId || task.id,
      completed_units: 1,
      external_messages_sent: 0,
    };
  }
  if (action === 'create_calendar_event') {
    const startMs = Date.parse(run.created_at) + Math.max(1, w.conditions?.days_before_due || 1) * 86400000;
    const startIso = new Date(startMs).toISOString();
    const endIso = new Date(startMs + 30 * 60_000).toISOString();
    const tz = w.schedule?.timezone || 'Africa/Nairobi';
    const title = `${w.name} · Follow-up`;
    let canonicalEventId: string | null = null;
    try {
      const createdCal = await insertErp(
        a,
        'calendar_event',
        {
          title,
          description: `Scheduled automatically by workflow "${w.name}" (${event.event_type}).`,
          starts_at: startIso,
          ends_at: endIso,
          all_day: false,
          timezone: tz,
          location: 'Workspace Follow-up',
          visibility: 'workspace',
          attendees: [{ user_id: a.actor, status: 'accepted' }],
          source_event_id: event.id,
          source_run_id: run.id,
        },
        { status: 'scheduled', due: startIso.slice(0, 10) },
      );
      canonicalEventId = createdCal.id;
    } catch {
      // Keep automation reminder resilient
    }
    const cal = await create(
      a,
      'calendar_automation_reminders',
      {
        title,
        canonical_calendar_event_id: canonicalEventId,
        source_event_id: event.id,
        source_run_id: run.id,
        start: startIso,
        end: endIso,
        timezone: tz,
        status: 'scheduled',
        created_by: a.actor,
      },
      run.id,
    );
    return {
      action,
      resource_id: canonicalEventId || cal.id,
      completed_units: 1,
      external_messages_sent: 0,
    };
  }
  return fail(400, 'Unsupported business workflow action');
}
