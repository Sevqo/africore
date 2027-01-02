import { dbAll } from '../db/adapter';
import { audit, fail, type Access } from '../platform/auth';
import { permitted } from '../platform/domain';
import { getMemberAccessOverride, memberCanUseApp } from '../platform/member-access';
import { all as allOpObjects, atomic as atomicOp, change as changeOp, create as createOpObject } from '../operations/store';
import { financialSnapshot } from '../operations/intelligence';
import { crmOverview, editCrmEntry } from '../operations/crm';
import { calendarEvents, cancelCalendarEvent, editCalendarEvent } from '../apps/phase3';
import { moveTask, workProjects } from '../erp/work';
import { decode as decodeErp, visible as visibleErp } from '../erp/store';
import { createDocument, documents, documentContent } from '../erp/documents';
import { inventoryOverview } from '../inventory/service';
import { listWorkChannels, postWorkChannelMessage } from '../erp/work-discussions';
import { readPublicWebpage } from './web-research';
import type { LlmToolDeclaration } from './providers';
import type { AgentToolDefinition, ComputerUseStep } from './tools';

export interface ExtendedToolResult {
  summary: string;
  record_id?: string | null;
  destination: { tab: string; app?: string; section?: string; record_id?: string };
  data: Record<string, unknown>;
  steps: ComputerUseStep[];
}

function moneyFmt(minor: number, currency: string): string {
  const major = (Number(minor || 0) / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${currency} ${major}`;
}

function parseJsonSafe(raw: unknown): any {
  if (raw && typeof raw === 'object') return raw;
  if (typeof raw !== 'string') return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function safeDecodeErpData(a: Access, row: any): any {
  try {
    return decodeErp(a, row).data || {};
  } catch {
    return parseJsonSafe(row?.data);
  }
}

export const EXTENDED_AGENT_TOOL_CATALOG: AgentToolDefinition[] = [
  {
    id: 'workspace_search',
    name: 'Universal workspace search',
    description:
      'Search across authorized workspace records including customers, invoices, orders, expenses, products, CRM leads, projects, tasks, documents, calendar meetings, support tickets, and Team Chat messages.',
    category: 'analysis',
    access_kind: 'read',
    workspace_kinds: ['business', 'personal', 'developer'],
    required_capability: 'read',
    default_permission: 'autonomous',
    credit_category: 'analysis_read',
    target_tab: 'Overview',
  },
  {
    id: 'summarize_workspace_item',
    name: 'Summarize workspace channel, project, or activity',
    description:
      'Produce a clean structured summary of a Team Chat channel, Work project, customer account, document, or recent workspace activity.',
    category: 'analysis',
    access_kind: 'read',
    workspace_kinds: ['business', 'personal', 'developer'],
    required_capability: 'read',
    default_permission: 'autonomous',
    credit_category: 'analysis_read',
    target_tab: 'Overview',
  },
  {
    id: 'read_public_url',
    name: 'Read & summarize public webpage',
    description:
      'Fetch and extract readable text from any public HTTPS webpage (SSRF-hardened; blocks local/private/metadata addresses) to answer questions or summarize articles.',
    category: 'analysis',
    access_kind: 'read',
    workspace_kinds: ['business', 'personal', 'developer'],
    required_capability: 'read',
    default_permission: 'autonomous',
    credit_category: 'analysis_read',
    target_tab: 'Overview',
  },
  {
    id: 'list_invoices_and_receivables',
    name: 'Inspect invoices & receivables',
    description:
      'List open, overdue, and paid invoices, unpaid balances, and recent payment receipts for this workspace.',
    category: 'finance',
    access_kind: 'read',
    workspace_kinds: ['business'],
    required_capability: 'read',
    default_permission: 'autonomous',
    credit_category: 'analysis_read',
    target_tab: 'Finance',
    target_app: 'finance',
  },
  {
    id: 'list_orders_and_sales',
    name: 'Inspect sales orders & quotations',
    description:
      'List recent sales orders, quotations, draft quotes, and order totals in AfriCore Sales.',
    category: 'crm',
    access_kind: 'read',
    workspace_kinds: ['business'],
    required_capability: 'read',
    default_permission: 'autonomous',
    credit_category: 'analysis_read',
    target_tab: 'Apps',
    target_app: 'sales',
  },
  {
    id: 'inspect_inventory_stock',
    name: 'Inspect inventory & stock levels',
    description:
      'List catalog products, current stock quantities, low-stock alerts, and warehouse totals in AfriCore Inventory.',
    category: 'operations',
    access_kind: 'read',
    workspace_kinds: ['business'],
    required_capability: 'read',
    default_permission: 'autonomous',
    credit_category: 'analysis_read',
    target_tab: 'Apps',
    target_app: 'inventory',
  },
  {
    id: 'inspect_accounting_reports',
    name: 'Inspect accounting & financial reports',
    description:
      'Inspect accounting journal entries, confirmed inflows/outflows, net cash movement, expenses, and payables/receivables summary.',
    category: 'finance',
    access_kind: 'read',
    workspace_kinds: ['business'],
    required_capability: 'read',
    default_permission: 'autonomous',
    credit_category: 'analysis_read',
    target_tab: 'Apps',
    target_app: 'accounting',
  },
  {
    id: 'list_crm_pipeline',
    name: 'Inspect CRM pipeline & leads',
    description:
      'List CRM leads and deals grouped by stage with expected revenue, customer links, and next follow-ups.',
    category: 'crm',
    access_kind: 'read',
    workspace_kinds: ['business'],
    required_capability: 'read',
    default_permission: 'autonomous',
    credit_category: 'analysis_read',
    target_tab: 'Apps',
    target_app: 'crm',
  },
  {
    id: 'update_crm_lead_stage',
    name: 'Update CRM lead stage',
    description:
      'Move an existing CRM lead or deal to a new pipeline stage (new, qualified, proposal, won, lost) with an optional note.',
    category: 'crm',
    access_kind: 'write',
    workspace_kinds: ['business'],
    required_capability: 'operations',
    default_permission: 'approval_required',
    credit_category: 'tool_action',
    target_tab: 'Apps',
    target_app: 'crm',
  },
  {
    id: 'inspect_people_hr',
    name: 'Inspect People & HR directory',
    description:
      'Summarize workspace employees, departments, pending leave requests, and attendance logs.',
    category: 'operations',
    access_kind: 'read',
    workspace_kinds: ['business'],
    required_capability: 'read',
    default_permission: 'autonomous',
    credit_category: 'analysis_read',
    target_tab: 'Apps',
    target_app: 'people',
  },
  {
    id: 'inspect_procurement',
    name: 'Inspect Procurement & suppliers',
    description:
      'Summarize registered suppliers, open purchase orders, and supplier bills in AfriCore Procurement.',
    category: 'operations',
    access_kind: 'read',
    workspace_kinds: ['business'],
    required_capability: 'read',
    default_permission: 'autonomous',
    credit_category: 'analysis_read',
    target_tab: 'Apps',
    target_app: 'procurement',
  },
  {
    id: 'inspect_support_and_marketing',
    name: 'Inspect Support tickets & Marketing',
    description:
      'List open support tickets by priority/SLA and active marketing campaigns.',
    category: 'operations',
    access_kind: 'read',
    workspace_kinds: ['business'],
    required_capability: 'read',
    default_permission: 'autonomous',
    credit_category: 'analysis_read',
    target_tab: 'Apps',
    target_app: 'support',
  },
  {
    id: 'list_work_and_calendar',
    name: 'Inspect Work projects, tasks & Calendar',
    description:
      'List active Work projects, open or urgent tasks, and upcoming Calendar meetings/events.',
    category: 'scheduling',
    access_kind: 'read',
    workspace_kinds: ['business', 'personal'],
    required_capability: 'read',
    default_permission: 'autonomous',
    credit_category: 'analysis_read',
    target_tab: 'Apps',
    target_app: 'calendar',
  },
  {
    id: 'post_channel_message',
    name: 'Post message to Team Chat channel',
    description:
      'Post an announcement, recap, or operational update into a Business Team Chat #channel.',
    category: 'communication',
    access_kind: 'write',
    workspace_kinds: ['business'],
    required_capability: 'operations',
    default_permission: 'approval_required',
    credit_category: 'tool_action',
    target_tab: 'Apps',
    target_app: 'work',
  },
  {
    id: 'create_document',
    name: 'Create workspace document',
    description:
      'Save a structured Markdown or plain-text document (executive brief, meeting notes, SOP, proposal, or personal note) inside AfriCore Documents.',
    category: 'operations',
    access_kind: 'write',
    workspace_kinds: ['business', 'personal'],
    required_capability: 'operations',
    default_permission: 'approval_required',
    credit_category: 'tool_action',
    target_tab: 'Apps',
    target_app: 'documents',
  },
  {
    id: 'inspect_personal_activity',
    name: 'Inspect Personal budgets, income & obligations',
    description:
      'Review personal monthly budgets vs actual expenses, personal income logs, upcoming obligations, and personal calendar schedule.',
    category: 'finance',
    access_kind: 'read',
    workspace_kinds: ['personal'],
    required_capability: 'read',
    default_permission: 'autonomous',
    credit_category: 'analysis_read',
    target_tab: 'Overview',
  },
  {
    id: 'manage_personal_budget',
    name: 'Set or update Personal monthly budget',
    description:
      'Create or update a monthly spending limit for a Personal expense category (e.g. Groceries, Transport, Utilities, Housing).',
    category: 'finance',
    access_kind: 'write',
    workspace_kinds: ['personal'],
    required_capability: 'finance',
    default_permission: 'approval_required',
    credit_category: 'tool_action',
    target_tab: 'Expenses',
  },
  {
    id: 'workspace_help',
    name: 'Workspace assistant greeting & help',
    description:
      'Respond conversationally to greetings, thank-yous, or capability questions with tailored quick actions for the active workspace.',
    category: 'communication',
    access_kind: 'read',
    workspace_kinds: ['business', 'personal', 'developer'],
    required_capability: 'read',
    default_permission: 'autonomous',
    credit_category: 'analysis_read',
    target_tab: 'Overview',
  },
  {
    id: 'update_or_cancel_meeting',
    name: 'Reschedule or cancel calendar meeting',
    description:
      'Reschedule an existing calendar meeting to a new date/time or cancel it cleanly with approval.',
    category: 'scheduling',
    access_kind: 'write',
    workspace_kinds: ['business', 'personal'],
    required_capability: 'operations',
    default_permission: 'approval_required',
    credit_category: 'tool_action',
    target_tab: 'Apps',
    target_app: 'calendar',
  },
  {
    id: 'complete_work_task',
    name: 'Complete or update Work task stage',
    description:
      'Mark an existing AfriCore Work task as completed or move it to another project board stage.',
    category: 'operations',
    access_kind: 'write',
    workspace_kinds: ['business'],
    required_capability: 'operations',
    default_permission: 'approval_required',
    credit_category: 'tool_action',
    target_tab: 'Apps',
    target_app: 'work',
  },
];

export const EXTENDED_TOOL_IDS = new Set(EXTENDED_AGENT_TOOL_CATALOG.map((t) => t.id));

async function checkAppReadable(a: Access, appId: string): Promise<boolean> {
  if (['owner', 'admin'].includes(a.role)) return true;
  const ov = await getMemberAccessOverride(a.org, a.actor);
  return memberCanUseApp(a.role, appId, 'business', ov);
}

export async function executeExtendedAgentTool(
  tool: AgentToolDefinition,
  a: Access,
  params: Record<string, unknown>,
  currency: string,
  idempotencySeed: string,
): Promise<ExtendedToolResult> {
  if (!permitted(a.role, tool.required_capability)) {
    fail(403, `Role ${a.role} cannot execute ${tool.name}`);
  }

  if (tool.id === 'read_public_url') {
    const rawUrl = String(params.url || '').trim();
    if (!rawUrl) fail(400, 'Provide an https:// public URL to read.');
    const page = await readPublicWebpage(rawUrl);
    return {
      summary: `**${page.title}**\nSource: ${page.url}\n\n${page.excerpt.slice(0, 2200)}`,
      destination: { tab: 'Overview' },
      data: { ...page },
      steps: [],
    };
  }

  if (tool.id === 'workspace_search') {
    const query = String(params.query || params.q || '').trim().toLowerCase();
    const limit = Math.min(20, Math.max(3, Number(params.limit || 10)));
    const matches: { kind: string; id: string; title: string; detail: string }[] = [];

    const [records, erpRows, opRows, productRows, crmRows, quoteRows] = await Promise.all([
      dbAll(
        'SELECT id, kind, data, created_at FROM ac_records WHERE org_id=? AND environment=? ORDER BY created_at DESC LIMIT 120',
        [a.org, a.environment],
      ).catch(() => []),
      dbAll(
        'SELECT * FROM ac_erp_objects WHERE org_id=? AND environment=? ORDER BY created_at DESC LIMIT 120',
        [a.org, a.environment],
      ).catch(() => []),
      dbAll(
        'SELECT id, kind, data, created_at FROM ac2_objects WHERE org_id=? AND environment=? AND kind IN (?,?,?,?,?) ORDER BY created_at DESC LIMIT 120',
        [a.org, a.environment, 'expenses', 'obligations', 'work_channel_message', 'personal_budgets', 'work_channel'],
      ).catch(() => []),
      dbAll(
        'SELECT id, sku, name, status, data FROM ac_products WHERE org_id=? AND environment=? ORDER BY updated_at DESC LIMIT 60',
        [a.org, a.environment],
      ).catch(() => []),
      dbAll(
        "SELECT id, kind, status, data FROM ac_crm_entries WHERE org_id=? AND environment=? AND status<>'archived' ORDER BY updated_at DESC LIMIT 60",
        [a.org, a.environment],
      ).catch(() => []),
      dbAll(
        'SELECT id, status, currency, data FROM ac_sales_quotes WHERE org_id=? AND environment=? ORDER BY updated_at DESC LIMIT 40',
        [a.org, a.environment],
      ).catch(() => []),
    ]);

    const matchText = (text: string) => !query || text.toLowerCase().includes(query);

    for (const r of records) {
      if (matches.length >= limit) break;
      const d = parseJsonSafe(r.data);
      const title = String(d.name || d.title || d.reference || d.invoice_number || d.sku || r.id.slice(0, 8));
      const detail = `${r.kind} · status=${d.status || 'active'}${d.amount_minor || d.total_minor ? ` · ${moneyFmt(Number(d.amount_minor || d.total_minor || 0), d.currency || currency)}` : ''}`;
      if (matchText(`${r.kind} ${title} ${JSON.stringify(d).slice(0, 400)}`)) {
        matches.push({ kind: String(r.kind), id: String(r.id), title, detail });
      }
    }
    for (const r of productRows) {
      if (matches.length >= limit) break;
      const d = parseJsonSafe(r.data);
      const title = String(r.name || d.name || r.sku || r.id.slice(0, 8));
      const detail = `product · SKU=${r.sku || '—'} · status=${r.status || 'active'}`;
      if (matchText(`product ${title} ${r.sku || ''} ${JSON.stringify(d).slice(0, 300)}`)) {
        matches.push({ kind: 'product', id: String(r.id), title, detail });
      }
    }
    for (const r of crmRows) {
      if (matches.length >= limit) break;
      const d = parseJsonSafe(r.data);
      const title = String(d.title || d.name || r.id.slice(0, 8));
      const detail = `crm_${r.kind || 'lead'} · stage=${d.stage || r.status || 'new'}`;
      if (matchText(`crm ${title} ${d.stage || ''} ${JSON.stringify(d).slice(0, 300)}`)) {
        matches.push({ kind: `crm_${r.kind || 'lead'}`, id: String(r.id), title, detail });
      }
    }
    for (const r of quoteRows) {
      if (matches.length >= limit) break;
      const d = parseJsonSafe(r.data);
      const title = String(d.title || d.reference || r.id.slice(0, 8));
      const detail = `sales_quote · status=${r.status || 'draft'}`;
      if (matchText(`sales_quote ${title} ${JSON.stringify(d).slice(0, 300)}`)) {
        matches.push({ kind: 'sales_quote', id: String(r.id), title, detail });
      }
    }
    for (const r of erpRows) {
      if (matches.length >= limit) break;
      const d = safeDecodeErpData(a, r);
      const title = String(d.name || d.title || d.subject || d.filename || d.full_name || r.id.slice(0, 8));
      const detail = `${r.kind} · status=${r.status || d.status || 'active'}`;
      if (matchText(`${r.kind} ${title} ${JSON.stringify(d).slice(0, 400)}`)) {
        matches.push({ kind: String(r.kind), id: String(r.id), title, detail });
      }
    }
    for (const r of opRows) {
      if (matches.length >= limit) break;
      const d = parseJsonSafe(r.data);
      if (r.kind === 'work_channel_message' && d.deleted) continue;
      const title = String(d.name || d.category || d.description || d.body || r.id.slice(0, 8)).slice(0, 90);
      const detail = `${r.kind}${d.amount_minor ? ` · ${moneyFmt(d.amount_minor, d.currency || currency)}` : ''}`;
      if (matchText(`${r.kind} ${title} ${JSON.stringify(d).slice(0, 300)}`)) {
        matches.push({ kind: String(r.kind), id: String(r.id), title, detail });
      }
    }

    const lines = [
      `**Workspace Search${query ? `: "${query}"` : ''}** (${matches.length} matching records in this workspace)`,
      ...matches.map((m, idx) => `${idx + 1}. **${m.title}** (${m.detail})`),
    ];
    if (matches.length === 0) {
      lines.push(`• No matching records found for "${query}" inside this workspace.`);
    }
    return {
      summary: lines.join('\n'),
      destination: { tab: 'Overview' },
      data: { query, count: matches.length, matches },
      steps: [],
    };
  }

  if (tool.id === 'summarize_workspace_item') {
    const topic = String(params.topic || params.channel || params.query || '').trim();
    const kind = String(params.kind || 'auto').toLowerCase();

    // Channel recap summary if channel name requested
    if (kind === 'channel' || (topic && /^#?[a-z0-9-]+$/i.test(topic))) {
      try {
        const dir = await listWorkChannels(a);
        const cleanSlug = topic.replace(/^#/, '').toLowerCase();
        const ch = (dir.channels || []).find(
          (c: any) => !String(c.id).startsWith('dm:') && (c.slug === cleanSlug || c.name.toLowerCase() === cleanSlug),
        );
        if (ch) {
          const allMsgs = (await allOpObjects(a, 'work_channel_message'))
            .filter((m) => m.channel_id === ch.id && !m.deleted)
            .sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)))
            .slice(0, 15)
            .reverse();
          const summaryLines = [
            `**Channel Summary: #${ch.name}** (${allMsgs.length} recent messages)`,
            ...(allMsgs.length === 0
              ? ['• No messages posted in this channel yet.']
              : allMsgs.map((m) => `• **${m.author_name || 'Member'}**: ${String(m.body || '').slice(0, 180)}`)),
          ];
          return {
            summary: summaryLines.join('\n'),
            destination: { tab: 'Apps', app: 'work', section: 'discussions' },
            data: { channel: ch.name, message_count: allMsgs.length, messages: allMsgs.slice(-10) },
            steps: [],
          };
        }
      } catch {
        // fall through to general workspace summary
      }
    }

    // Document summary if matching document found
    if (topic) {
      try {
        const docRes = await documents(a, { view: 'recent', q: topic, offset: 0 });
        const doc = (docRes?.data || [])[0] as any;
        if (doc && (doc.doc_kind || doc.kind) !== 'folder') {
          let preview = '';
          try {
            const content = await documentContent(a, doc.id);
            if (content?.content_base64 && /^text\/|json|xml|csv/.test(String(content.content_type || ''))) {
              preview = Buffer.from(content.content_base64, 'base64').toString('utf8').slice(0, 2000);
            }
          } catch {
            // metadata only
          }
          const name = doc.data?.name || doc.name || 'Document';
          return {
            summary: `**Document Summary: ${name}**\n• Description: ${doc.data?.description || 'None'}\n${preview ? `\n${preview}` : '• Binary document attached (metadata available).'}`,
            destination: { tab: 'Apps', app: 'documents' },
            data: { document_id: doc.id, name, preview },
            steps: [],
          };
        }
      } catch {
        // fall through
      }
    }

    // General workspace activity summary
    const [snap, projectsRes, calRes] = await Promise.all([
      financialSnapshot(a, { currency }).catch(() => null),
      workProjects(a).catch(() => ({ data: [] })),
      calendarEvents(a).catch(() => ({ data: [] })),
    ]);
    const totals = (snap as any)?.totals || {};
    const confirmedIn = Number(totals.confirmed_inflows_minor || 0);
    const outflows = Number(totals.recorded_outflows_minor || 0);
    const unpaid = Number(totals.outstanding_minor || 0);
    const projects = (projectsRes as any)?.data || [];
    const events = (calRes as any)?.data || [];

    return {
      summary: [
        `**Workspace Summary (${currency})**`,
        `• Confirmed Inflows: **${moneyFmt(confirmedIn, currency)}** · Outflows: **${moneyFmt(outflows, currency)}**`,
        `• Open Receivables: **${moneyFmt(unpaid, currency)}**`,
        `• Work Projects: **${projects.length}** active · Calendar Events: **${events.length}** scheduled`,
      ].join('\n'),
      destination: { tab: 'Overview' },
      data: {
        confirmed_inflow_minor: confirmedIn,
        recorded_outflow_minor: outflows,
        unpaid_receivables_minor: unpaid,
        projects_count: projects.length,
        events_count: events.length,
      },
      steps: [],
    };
  }

  if (tool.id === 'list_invoices_and_receivables') {
    const statusFilter = String(params.status || '').toLowerCase();
    const rows = await dbAll(
      "SELECT id, data, created_at FROM ac_records WHERE org_id=? AND environment=? AND kind='invoices' ORDER BY created_at DESC LIMIT 50",
      [a.org, a.environment],
    );
    const today = new Date().toISOString().slice(0, 10);
    const items = rows
      .map((r) => {
        const d = parseJsonSafe(r.data);
        const status = String(d.status || 'draft').toLowerCase();
        const due = String(d.due_date || '');
        const overdue = Boolean(due && due < today && !['paid', 'cancelled', 'void'].includes(status));
        return {
          id: r.id,
          reference: String(d.invoice_number || d.reference || r.id.slice(0, 8)),
          customer_name: String(d.customer_name || d.customer_id || 'Customer'),
          status: overdue ? 'overdue' : status,
          amount_minor: Number(d.total_minor ?? d.amount_minor ?? 0),
          currency: String(d.currency || currency),
          due_date: due || null,
        };
      })
      .filter((inv) => !statusFilter || statusFilter === 'all' || inv.status === statusFilter);

    const totalMinor = items.reduce((sum, i) => sum + i.amount_minor, 0);
    const overdueCount = items.filter((i) => i.status === 'overdue').length;
    const lines = [
      `**Invoices & Receivables** (${items.length} shown · ${overdueCount} overdue · total ${moneyFmt(totalMinor, currency)})`,
      ...items
        .slice(0, 12)
        .map(
          (i, idx) =>
            `${idx + 1}. **${i.reference}** · ${i.customer_name} · ${moneyFmt(i.amount_minor, i.currency)} · ${i.status.toUpperCase()}${i.due_date ? ` (due ${i.due_date})` : ''}`,
        ),
    ];
    if (items.length === 0) lines.push('• No matching invoices found.');
    return {
      summary: lines.join('\n'),
      destination: { tab: 'Finance' },
      data: { count: items.length, overdue_count: overdueCount, total_minor: totalMinor, invoices: items.slice(0, 20) },
      steps: [],
    };
  }

  if (tool.id === 'list_orders_and_sales') {
    const [orders, quotes] = await Promise.all([
      dbAll(
        "SELECT id, data, created_at FROM ac_records WHERE org_id=? AND environment=? AND kind='orders' ORDER BY created_at DESC LIMIT 30",
        [a.org, a.environment],
      ).catch(() => []),
      dbAll(
        'SELECT id, status, currency, data, created_at FROM ac_sales_quotes WHERE org_id=? AND environment=? ORDER BY created_at DESC LIMIT 30',
        [a.org, a.environment],
      ).catch(() => []),
    ]);
    const orderItems = orders.map((r) => {
      const d = parseJsonSafe(r.data);
      return {
        id: r.id,
        reference: String(d.reference || d.order_number || r.id.slice(0, 8)),
        customer: String(d.customer_name || d.customer_id || 'Customer'),
        status: String(d.status || 'pending'),
        amount_minor: Number(d.total_minor ?? d.amount_minor ?? 0),
        currency: String(d.currency || currency),
      };
    });
    const quoteItems = quotes.map((r) => {
      const d = parseJsonSafe(r.data);
      return {
        id: r.id,
        title: String(d.title || d.reference || d.customer_name || r.id.slice(0, 8)),
        status: String(r.status || 'draft'),
        total_minor: Number(d.total_minor ?? d.amount_minor ?? 0),
        currency: String(r.currency || d.currency || currency),
      };
    });
    const lines = [
      `**Sales Orders & Quotations** (${orderItems.length} orders · ${quoteItems.length} quotations)`,
      ...orderItems
        .slice(0, 8)
        .map((o) => `• Order **${o.reference}** · ${o.customer} · ${moneyFmt(o.amount_minor, o.currency)} (${o.status})`),
      ...quoteItems
        .slice(0, 6)
        .map((q) => `• Quote **${q.title}** · ${moneyFmt(q.total_minor, q.currency)} (${q.status})`),
    ];
    if (orderItems.length === 0 && quoteItems.length === 0) {
      lines.push('• No sales orders or quotations recorded yet.');
    }
    return {
      summary: lines.join('\n'),
      destination: { tab: 'Apps', app: 'sales' },
      data: { orders: orderItems.slice(0, 15), quotations: quoteItems.slice(0, 15) },
      steps: [],
    };
  }

  if (tool.id === 'inspect_inventory_stock') {
    const [overview, products, stockAgg] = await Promise.all([
      inventoryOverview(a).catch(() => null),
      dbAll(
        'SELECT id, sku, name, status, data FROM ac_products WHERE org_id=? AND environment=? ORDER BY updated_at DESC LIMIT 60',
        [a.org, a.environment],
      ).catch(() => []),
      dbAll(
        'SELECT product_id, SUM(quantity_milli) AS on_hand_milli FROM ac_stock_movements WHERE org_id=? AND environment=? GROUP BY product_id',
        [a.org, a.environment],
      ).catch(() => []),
    ]);
    const qtyByProduct = new Map<string, number>();
    for (const row of stockAgg) {
      qtyByProduct.set(String(row.product_id), Math.round(Number(row.on_hand_milli || 0) / 1000));
    }
    const lowStockOnly = Boolean(params.low_stock_only);
    const items = products
      .map((r) => {
        const d = parseJsonSafe(r.data);
        const qty = qtyByProduct.has(String(r.id))
          ? qtyByProduct.get(String(r.id))!
          : Number(d.stock_quantity ?? d.quantity_on_hand ?? 0);
        const reorder = Number(d.reorder_point ?? d.low_stock_threshold ?? 5);
        return {
          id: r.id,
          name: String(r.name || d.name || 'Product'),
          sku: String(r.sku || d.sku || ''),
          quantity: qty,
          reorder_point: reorder,
          low_stock: qty <= reorder,
          sale_price_minor: Number(d.unit_price_minor ?? d.sale_price_minor ?? d.price_minor ?? 0),
          currency: String(d.currency || currency),
        };
      })
      .filter((p) => !lowStockOnly || p.low_stock);

    const lowCount = items.filter((p) => p.low_stock).length;
    const lines = [
      `**Inventory Stock Snapshot** (${items.length} products · ${lowCount} low-stock alerts)`,
      ...items
        .slice(0, 12)
        .map(
          (p) =>
            `• **${p.name}**${p.sku ? ` (${p.sku})` : ''} — Qty: **${p.quantity}**${p.low_stock ? ' ⚠️ Low' : ''} · ${moneyFmt(p.sale_price_minor, p.currency)}`,
        ),
    ];
    if (items.length === 0) lines.push('• No catalog products recorded yet.');
    return {
      summary: lines.join('\n'),
      destination: { tab: 'Apps', app: 'inventory' },
      data: { overview, count: items.length, low_stock_count: lowCount, products: items.slice(0, 20) },
      steps: [],
    };
  }

  if (tool.id === 'inspect_accounting_reports') {
    const [snap, entries, expenses] = await Promise.all([
      financialSnapshot(a, { currency }).catch(() => null),
      dbAll(
        'SELECT id, reference, status, currency, entry_on, source_type FROM ac_accounting_entries WHERE org_id=? AND environment=? ORDER BY entry_on DESC, created_at DESC LIMIT 30',
        [a.org, a.environment],
      ).catch(() => []),
      allOpObjects(a, 'expenses').catch(() => []),
    ]);
    const totals = (snap as any)?.totals || {};
    const confirmedIn = Number(totals.confirmed_inflows_minor || 0);
    const outflows = Number(totals.recorded_outflows_minor || 0);
    const net = Number(totals.net_movement_minor ?? confirmedIn - outflows);
    const unpaid = Number(totals.outstanding_minor || 0);
    return {
      summary: [
        `**Accounting & Financial Summary (${currency})**`,
        `• Confirmed Inflows: **${moneyFmt(confirmedIn, currency)}**`,
        `• Recorded Outflows & Expenses: **${moneyFmt(outflows, currency)}** (${expenses.length} expense items)`,
        `• Net Cash Movement: **${moneyFmt(net, currency)}**`,
        `• Open Receivables: **${moneyFmt(unpaid, currency)}**`,
        `• Journal Entries Logged: **${entries.length}** recent entries`,
      ].join('\n'),
      destination: { tab: 'Apps', app: 'accounting' },
      data: {
        confirmed_inflow_minor: confirmedIn,
        recorded_outflow_minor: outflows,
        net_minor: net,
        unpaid_receivables_minor: unpaid,
        journal_entries_count: entries.length,
        expenses_count: expenses.length,
      },
      steps: [],
    };
  }

  if (tool.id === 'list_crm_pipeline') {
    const stageFilter = String(params.stage || '').toLowerCase();
    const [overview, rows] = await Promise.all([
      crmOverview(a).catch(() => null),
      dbAll(
        "SELECT id, kind, status, customer_id, data, updated_at FROM ac_crm_entries WHERE org_id=? AND environment=? AND status<>'archived' ORDER BY updated_at DESC LIMIT 40",
        [a.org, a.environment],
      ).catch(() => []),
    ]);
    const parsedDeals = rows.map((r: any) => {
      const d = parseJsonSafe(r.data);
      return {
        id: String(r.id),
        title: String(d.title || d.name || 'CRM Deal'),
        stage: String(d.stage || r.status || 'new'),
        value_minor: Number(d.value_minor ?? d.amount_minor ?? d.expected_revenue_minor ?? 0),
        currency: String(d.currency || currency),
        customer_id: r.customer_id || null,
      };
    });
    const deals = parsedDeals.filter(
      (d) => !stageFilter || d.stage.toLowerCase() === stageFilter,
    );
    const totalMinor = deals.reduce((s, r) => s + r.value_minor, 0);
    const lines = [
      `**CRM Pipeline** (${deals.length} deals · total value ${moneyFmt(totalMinor, currency)})`,
      ...deals
        .slice(0, 12)
        .map(
          (d, idx) =>
            `${idx + 1}. **${d.title}** — Stage: **${d.stage}** · ${moneyFmt(d.value_minor, d.currency)} (ID: \`${d.id.slice(0, 8)}\`)`,
        ),
    ];
    if (deals.length === 0) lines.push('• No matching CRM deals in this pipeline yet.');
    return {
      summary: lines.join('\n'),
      destination: { tab: 'Apps', app: 'crm' },
      data: { overview, count: deals.length, total_minor: totalMinor, deals: deals.slice(0, 20) },
      steps: [],
    };
  }

  if (tool.id === 'update_crm_lead_stage') {
    const stage = String(params.stage || 'qualified').toLowerCase();
    const validStages = ['new', 'qualified', 'proposal', 'negotiation', 'won', 'lost'];
    const targetStage = validStages.includes(stage) ? stage : 'qualified';
    const note = String(params.note || '').slice(0, 400);
    const leadId = String(params.lead_id || '').trim();
    const leadTitle = String(params.title || params.lead_name || '').trim().toLowerCase();

    const rows = await dbAll(
      "SELECT id, kind, status, data FROM ac_crm_entries WHERE org_id=? AND environment=? AND status<>'archived' ORDER BY updated_at DESC LIMIT 50",
      [a.org, a.environment],
    );
    const parsed = rows.map((r: any) => {
      const d = parseJsonSafe(r.data);
      return {
        id: String(r.id),
        title: String(d.title || d.name || 'CRM Deal'),
        stage: String(d.stage || r.status || 'new'),
      };
    });
    const match =
      (leadId && parsed.find((r) => r.id === leadId || r.id.startsWith(leadId))) ||
      (leadTitle && parsed.find((r) => r.title.toLowerCase().includes(leadTitle))) ||
      parsed[0];
    if (!match) fail(404, 'No matching CRM lead found to update.');

    await editCrmEntry(
      a,
      match.id,
      { stage: targetStage, ...(note ? { notes: note } : {}) },
      'agent-crm-stage-' + idempotencySeed,
    );
    return {
      summary: `Moved CRM lead **${match.title}** from \`${match.stage}\` → **${targetStage}**.`,
      record_id: match.id,
      destination: { tab: 'Apps', app: 'crm' },
      data: { lead_id: match.id, title: match.title, previous_stage: match.stage, stage: targetStage },
      steps: [],
    };
  }

  if (tool.id === 'inspect_people_hr') {
    if (!(await checkAppReadable(a, 'people'))) {
      fail(403, 'Your role does not have access to People & HR records.');
    }
    const [employees, leaveRows] = await Promise.all([
      visibleErp(a, 'employee').catch(() => []),
      visibleErp(a, 'leave_request').catch(() => []),
    ]);
    const pendingLeave = leaveRows.filter((l: any) =>
      ['pending', 'submitted', 'requested'].includes(String(l.status || l.data?.status || '').toLowerCase()),
    );
    const lines = [
      `**People & HR Overview** (${employees.length} employees · ${pendingLeave.length} pending leave requests)`,
      ...employees.slice(0, 10).map((e: any) => {
        const d = e.data || {};
        return `• **${d.full_name || d.name || 'Employee'}** — ${d.job_title || d.title || d.department || 'Staff'} (${e.status || 'active'})`;
      }),
    ];
    if (employees.length === 0) lines.push('• No employee records created yet.');
    return {
      summary: lines.join('\n'),
      destination: { tab: 'Apps', app: 'people' },
      data: { employees_count: employees.length, pending_leave_count: pendingLeave.length },
      steps: [],
    };
  }

  if (tool.id === 'inspect_procurement') {
    const [suppliers, pos, bills] = await Promise.all([
      visibleErp(a, 'supplier_profile').catch(() => []),
      visibleErp(a, 'purchase_order').catch(() => []),
      visibleErp(a, 'supplier_bill').catch(() => []),
    ]);
    const lines = [
      `**Procurement Overview** (${suppliers.length} suppliers · ${pos.length} purchase orders · ${bills.length} vendor bills)`,
      ...pos.slice(0, 8).map((po: any) => {
        const d = po.data || {};
        return `• PO **${d.reference || d.number || po.id.slice(0, 8)}** · ${d.supplier_name || 'Supplier'} · ${moneyFmt(Number(d.total_minor || d.amount_minor || 0), String(d.currency || currency))} (${po.status})`;
      }),
      ...suppliers.slice(0, 4).map((s: any) => {
        const d = s.data || {};
        return `• Supplier **${d.name || s.id.slice(0, 8)}** (${s.status || 'active'})`;
      }),
    ];
    if (pos.length === 0 && suppliers.length === 0) lines.push('• No suppliers or purchase orders logged yet.');
    return {
      summary: lines.join('\n'),
      destination: { tab: 'Apps', app: 'procurement' },
      data: { suppliers_count: suppliers.length, purchase_orders_count: pos.length, supplier_bills_count: bills.length },
      steps: [],
    };
  }

  if (tool.id === 'inspect_support_and_marketing') {
    const [tickets, campaigns] = await Promise.all([
      visibleErp(a, 'support_ticket').catch(() => []),
      visibleErp(a, 'marketing_campaign').catch(() => []),
    ]);
    const lines = [
      `**Support & Marketing Snapshot** (${tickets.length} support tickets · ${campaigns.length} marketing campaigns)`,
      ...tickets.slice(0, 8).map((t: any) => {
        const d = t.data || {};
        return `• Ticket **${d.subject || d.title || t.id.slice(0, 8)}** · priority: ${d.priority || 'normal'} (${t.status || 'open'})`;
      }),
      ...campaigns.slice(0, 5).map((c: any) => {
        const d = c.data || {};
        return `• Campaign **${d.name || d.title || c.id.slice(0, 8)}** · ${String(d.channel || 'email').toUpperCase()} (${c.status || 'draft'})`;
      }),
    ];
    if (tickets.length === 0 && campaigns.length === 0) {
      lines.push('• No support tickets or marketing campaigns recorded yet.');
    }
    return {
      summary: lines.join('\n'),
      destination: { tab: 'Apps', app: 'support' },
      data: { tickets_count: tickets.length, campaigns_count: campaigns.length },
      steps: [],
    };
  }

  if (tool.id === 'list_work_and_calendar') {
    const [projectsRes, tasks, calRes] = await Promise.all([
      workProjects(a).catch(() => ({ data: [] })),
      visibleErp(a, 'work_task').catch(() => []),
      calendarEvents(a).catch(() => ({ data: [] })),
    ]);
    const projects = (projectsRes as any)?.data || [];
    const events = (calRes as any)?.data || [];
    const lines = [
      `**Work & Calendar Schedule** (${projects.length} projects · ${tasks.length} tasks · ${events.length} calendar events)`,
      ...events.slice(0, 8).map((e: any) => {
        const d = e.data || e;
        const when = String(d.start || d.starts_at || '').slice(0, 16).replace('T', ' ');
        return `• Meeting **${d.title || 'Event'}** — ${when || 'Scheduled'}${d.location ? ` (${d.location})` : ''}`;
      }),
      ...tasks.slice(0, 8).map((t: any) => {
        const d = t.data || {};
        return `• Task **${d.title || t.id.slice(0, 8)}** (${t.stage || t.status || d.status || 'open'})`;
      }),
    ];
    if (events.length === 0 && tasks.length === 0 && projects.length === 0) {
      lines.push('• No projects, tasks, or meetings scheduled yet.');
    }
    return {
      summary: lines.join('\n'),
      destination: { tab: 'Apps', app: 'calendar' },
      data: { projects_count: projects.length, tasks_count: tasks.length, events_count: events.length },
      steps: [],
    };
  }

  if (tool.id === 'post_channel_message') {
    const channelHint = String(params.channel || params.channel_name || 'general').replace(/^#/, '').toLowerCase();
    const body = String(params.body || params.message || '').trim().slice(0, 3500);
    if (!body) fail(400, 'Message body is required to post in a Team Chat channel.');
    const dir = await listWorkChannels(a);
    const target =
      (dir.channels || []).find(
        (c: any) => !String(c.id).startsWith('dm:') && (c.slug === channelHint || c.id === channelHint || c.name.toLowerCase() === channelHint),
      ) || (dir.channels || []).find((c: any) => !String(c.id).startsWith('dm:'));
    if (!target) throw fail(404, 'No Team Chat channel found in this workspace.');

    const posted = await postWorkChannelMessage(a, target.id, {
      body,
      reply_to: null,
      mentions: [],
      attachments: [],
      currency,
    });
    return {
      summary: `Posted update to **#${target.name}**: "${body.slice(0, 140)}${body.length > 140 ? '…' : ''}"`,
      record_id: posted?.message?.id || null,
      destination: { tab: 'Apps', app: 'work', section: 'discussions' },
      data: { channel_id: target.id, channel_name: target.name, message_id: posted?.message?.id || null },
      steps: [],
    };
  }

  if (tool.id === 'create_document') {
    const title = String(params.title || params.name || 'Agent Workspace Note').trim().slice(0, 140);
    const content = String(params.content || params.body || title).trim().slice(0, 30_000);
    const description = String(params.description || 'Created by AfriCore Workspace Agent').slice(0, 400);
    const safeFile =
      title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60) || 'workspace-note';
    const created = await createDocument(
      a,
      {
        kind: 'file',
        metadata: { name: title, description, tags: ['agent'] },
        policy: { visibility: 'private', grants: [], folder_id: null, inherit_folder: false, employee_id: null },
        file: {
          filename: `${safeFile}.txt`,
          content_type: 'text/plain',
          content_base64: Buffer.from(content, 'utf8').toString('base64'),
        },
      },
      'agent-doc-' + idempotencySeed,
    );
    return {
      summary: `Saved workspace document **"${title}"** (${safeFile}.txt) in AfriCore Documents.`,
      record_id: created?.id || null,
      destination: { tab: 'Apps', app: 'documents' },
      data: { document_id: created?.id || null, title, filename: `${safeFile}.txt` },
      steps: [],
    };
  }

  if (tool.id === 'inspect_personal_activity') {
    const [budgets, expenses, obligations, incomeRows, calRes] = await Promise.all([
      allOpObjects(a, 'personal_budgets').catch(() => []),
      allOpObjects(a, 'expenses').catch(() => []),
      allOpObjects(a, 'obligations').catch(() => []),
      dbAll(
        'SELECT amount_minor, currency, description, occurred_on FROM ac_personal_income WHERE workspace_id=? AND environment=? ORDER BY occurred_on DESC LIMIT 40',
        [a.org, a.environment],
      ).catch(() => []),
      calendarEvents(a).catch(() => ({ data: [] })),
    ]);

    const totalIncome = incomeRows.reduce((s: number, r: any) => s + Number(r.amount_minor || 0), 0);
    const totalExpenses = expenses.reduce((s: number, r: any) => s + Number(r.amount_minor || 0), 0);
    const spendByCat = new Map<string, number>();
    for (const ex of expenses) {
      const cat = String(ex.category || 'general').toLowerCase();
      spendByCat.set(cat, (spendByCat.get(cat) || 0) + Number(ex.amount_minor || 0));
    }

    const lines = [
      `**Personal Activity & Budget Overview (${currency})**`,
      `• Recorded Personal Income: **${moneyFmt(totalIncome, currency)}** (${incomeRows.length} entries)`,
      `• Recorded Personal Expenses: **${moneyFmt(totalExpenses, currency)}** (${expenses.length} entries)`,
      `• Net Personal Cashflow: **${moneyFmt(totalIncome - totalExpenses, currency)}**`,
      `• Active Budgets: **${budgets.length}** · Upcoming Obligations: **${obligations.length}** · Calendar Events: **${((calRes as any)?.data || []).length}**`,
    ];
    for (const b of budgets.slice(0, 8)) {
      const cat = String(b.category || 'general');
      const spent = spendByCat.get(cat.toLowerCase()) || 0;
      const limit = Number(b.monthly_limit_minor || 0);
      const pct = limit > 0 ? Math.round((spent / limit) * 100) : 0;
      lines.push(`• Budget **${cat}**: ${moneyFmt(spent, b.currency || currency)} / ${moneyFmt(limit, b.currency || currency)} (${pct}%)`);
    }
    return {
      summary: lines.join('\n'),
      destination: { tab: 'Overview' },
      data: {
        total_income_minor: totalIncome,
        total_expenses_minor: totalExpenses,
        budgets_count: budgets.length,
        obligations_count: obligations.length,
        events_count: ((calRes as any)?.data || []).length,
      },
      steps: [],
    };
  }

  if (tool.id === 'manage_personal_budget') {
    const category = String(params.category || 'General').trim().slice(0, 60);
    const monthlyLimitMinor = Math.max(
      100,
      Math.round(Number(params.monthly_limit_minor || params.limit_minor || params.amount_minor || 150000)),
    );
    const saved = await atomicOp(a, async () => {
      const existing = (await allOpObjects(a, 'personal_budgets')).find(
        (b) => String(b.category || '').toLowerCase() === category.toLowerCase() && String(b.currency || currency) === currency,
      );
      if (existing) {
        return changeOp(a, existing, { monthly_limit_minor: monthlyLimitMinor });
      }
      return createOpObject(a, 'personal_budgets', {
        category,
        currency,
        monthly_limit_minor: monthlyLimitMinor,
      });
    });
    await audit(a.org, a.actor, 'agent.personal_budget_saved', `${category}:${monthlyLimitMinor}`);
    return {
      summary: `Set Personal monthly budget for **${category}** to **${moneyFmt(monthlyLimitMinor, currency)}**.`,
      record_id: saved?.id || null,
      destination: { tab: 'Expenses' },
      data: { budget_id: saved?.id || null, category, monthly_limit_minor: monthlyLimitMinor, currency },
      steps: [],
    };
  }

  if (tool.id === 'workspace_help') {
    const intent = String(params.intent || 'greeting').toLowerCase();
    const isThanks = intent === 'thanks';
    const workspaceHint = String(params.workspace_kind || 'business');
    const quickActions =
      workspaceHint === 'personal'
        ? [
            { title: 'Check personal budgets & cashflow', action_prompt: 'Inspect my personal budgets, income, and expenses' },
            { title: 'Check upcoming calendar', action_prompt: 'What meetings do I have coming up?' },
            { title: 'Log a personal expense', action_prompt: 'Record a groceries expense of KES 3,500' },
          ]
        : workspaceHint === 'developer'
          ? [
              { title: 'Run API & webhook diagnostics', action_prompt: 'Inspect developer API diagnostics' },
              { title: 'Register a sandbox app', action_prompt: 'Create a developer sandbox application' },
            ]
          : [
              { title: 'Business health brief', action_prompt: 'How is our business performing this month?' },
              { title: 'Check overdue invoices', action_prompt: 'List overdue invoices and receivables' },
              { title: 'Check upcoming meetings & tasks', action_prompt: 'What meetings and tasks do I have scheduled?' },
              { title: 'Schedule a meeting', action_prompt: 'Schedule a team sync tomorrow at 10am' },
            ];
    const summary = isThanks
      ? "You're welcome! Let me know whenever you need to check records, run a forecast, schedule a meeting, or stage an update in your workspace."
      : `Hi! I'm your **AfriCore Workspace Agent**. I can inspect live data across your apps, summarize Team Chat or Documents, search the web, and stage actions like meetings, tasks, invoices, expenses, and CRM updates with your approval.\n\nWhat would you like to work on?`;
    return {
      summary,
      destination: { tab: 'Overview' },
      data: { intent, recommended_actions: quickActions },
      steps: [],
    };
  }

  if (tool.id === 'update_or_cancel_meeting') {
    const action = String(params.action || 'cancel').toLowerCase();
    const query = String(params.title || params.event_title || params.query || '').trim().toLowerCase();
    const eventId = String(params.event_id || '').trim();
    const events = await visibleErp(a, 'calendar_event').catch(() => []);
    const activeEvents = events.filter((e: any) => e.status === 'active');
    const match =
      (eventId && activeEvents.find((e: any) => e.id === eventId || e.id.startsWith(eventId))) ||
      (query &&
        activeEvents.find((e: any) =>
          String(e.data?.title || '').toLowerCase().includes(query),
        )) ||
      activeEvents[0];
    if (!match) fail(404, 'No matching active calendar meeting found.');

    if (action === 'cancel' || action === 'delete') {
      await cancelCalendarEvent(a, match.id, match.version, 'agent-cal-cancel-' + idempotencySeed);
      return {
        summary: `Cancelled calendar meeting **"${match.data?.title || 'Event'}"**.`,
        record_id: match.id,
        destination: { tab: 'Apps', app: 'calendar' },
        data: { event_id: match.id, title: match.data?.title, action: 'cancelled' },
        steps: [],
      };
    }

    // Reschedule existing meeting
    const hoursFromNow = Number(params.hours_from_now || 24);
    const startDt = new Date(Date.now() + hoursFromNow * 3600_000);
    if (params.preferred_hour !== undefined && params.preferred_hour !== null) {
      startDt.setUTCHours(Number(params.preferred_hour), Number(params.preferred_minute || 0), 0, 0);
    }
    const durationMin = Math.max(15, Math.min(480, Number(params.duration_minutes || 45)));
    const newStart = String(params.starts_at || startDt.toISOString());
    const newEnd = new Date(Date.parse(newStart) + durationMin * 60_000).toISOString();
    const oldData = match.data || {};
    await editCalendarEvent(
      a,
      match.id,
      {
        title: String(params.new_title || oldData.title || 'Meeting'),
        description: String(oldData.description || ''),
        start: newStart,
        end: newEnd,
        timezone: String(oldData.timezone || 'Africa/Nairobi'),
        location: String(params.location || oldData.location || ''),
        meeting_url: String(oldData.meeting_url || ''),
        visibility: oldData.visibility || 'workspace',
        recurrence: oldData.recurrence || 'none',
        attendees: Array.isArray(oldData.attendees)
          ? oldData.attendees.map((p: any) => p.user_id || p).filter(Boolean)
          : [],
        expected_version: match.version,
      },
      'agent-cal-edit-' + idempotencySeed,
    );
    return {
      summary: `Rescheduled meeting **"${oldData.title || 'Event'}"** to **${newStart.slice(0, 16).replace('T', ' ')}** (${durationMin} min).`,
      record_id: match.id,
      destination: { tab: 'Apps', app: 'calendar' },
      data: { event_id: match.id, title: oldData.title, start: newStart, end: newEnd, action: 'rescheduled' },
      steps: [],
    };
  }

  if (tool.id === 'complete_work_task') {
    const query = String(params.title || params.task_title || params.query || '').trim().toLowerCase();
    const taskId = String(params.task_id || '').trim();
    const targetStageHint = String(params.stage || 'Complete').trim();
    const projectsRes = await workProjects(a).catch(() => ({ data: [] }));
    const projects = (projectsRes as any)?.data || [];
    const tasks = await visibleErp(a, 'work_task').catch(() => []);
    const openTasks = tasks.filter((t: any) => t.status !== 'completed');
    const match =
      (taskId && tasks.find((t: any) => t.id === taskId || t.id.startsWith(taskId))) ||
      (query &&
        openTasks.find((t: any) =>
          String(t.data?.title || '').toLowerCase().includes(query),
        )) ||
      openTasks[0];
    if (!match) fail(404, 'No matching open Work task found to update.');

    const project = projects.find((p: any) => p.id === match.root_id);
    if (!project) fail(404, 'Parent Work project not found for task.');
    const stages: string[] = Array.isArray(project.data?.stages)
      ? project.data.stages
      : ['Planned', 'In progress', 'Review', 'Complete'];
    const destStage =
      stages.find((s) => s.toLowerCase() === targetStageHint.toLowerCase()) ||
      stages[stages.length - 1] ||
      'Complete';
    const isComplete = /complete|done|closed/i.test(destStage);

    await moveTask(
      a,
      project.id,
      {
        task_id: match.id,
        stage: destStage,
        task_status: isComplete ? 'completed' : 'in_progress',
        expected_project_version: Number(project.version || 1),
        expected_task_version: Number(match.version || 1),
      },
      'agent-task-done-' + idempotencySeed,
    );
    return {
      summary: `Moved Work task **"${match.data?.title || 'Task'}"** to **${destStage}**${isComplete ? ' (marked complete)' : ''}.`,
      record_id: match.id,
      destination: { tab: 'Apps', app: 'work' },
      data: { task_id: match.id, project_id: project.id, title: match.data?.title, stage: destStage },
      steps: [],
    };
  }

  return fail(400, 'Unsupported extended agent tool: ' + tool.id);
}

/** OpenAI/Anthropic/Gemini-compatible JSON Schema tool declarations for LLM function calling. */
const TOOL_PARAM_SCHEMAS: Record<string, Record<string, unknown>> = {
  workspace_search: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'Search keywords (customer, invoice, product, project, document, or chat topic)' },
      limit: { type: 'integer', description: 'Max matching records (3-20)' },
    },
    required: ['query'],
  },
  summarize_workspace_item: {
    type: 'object',
    properties: {
      kind: { type: 'string', enum: ['auto', 'channel', 'document', 'workspace'], description: 'What to summarize' },
      topic: { type: 'string', description: 'Channel slug (e.g. announcements), document name, or topic' },
    },
  },
  web_research: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'Privacy-safe public web search query (never include private customer PII)' },
    },
    required: ['query'],
  },
  read_public_url: {
    type: 'object',
    properties: {
      url: { type: 'string', description: 'Public https:// URL to fetch and read' },
    },
    required: ['url'],
  },
  analyze_business: {
    type: 'object',
    properties: {
      focus: { type: 'string', description: 'Optional focus area (sales, cashflow, receivables, growth, operations)' },
    },
  },
  analyze_app: {
    type: 'object',
    properties: {
      app_id: { type: 'string', description: 'AfriCore app id (crm, inventory, work, finance, accounting, sales, people, documents, support, procurement, pos, commerce)' },
    },
    required: ['app_id'],
  },
  fetch_document: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'Document filename or keyword to find' },
    },
    required: ['query'],
  },
  forecast_cashflow: {
    type: 'object',
    properties: {
      horizon_days: { type: 'integer', enum: [7, 30, 60, 90], description: 'Cashflow forecast horizon in days' },
    },
  },
  list_invoices_and_receivables: {
    type: 'object',
    properties: {
      status: { type: 'string', enum: ['all', 'draft', 'open', 'overdue', 'paid'], description: 'Filter invoices by status' },
    },
  },
  list_orders_and_sales: { type: 'object', properties: {} },
  inspect_inventory_stock: {
    type: 'object',
    properties: {
      low_stock_only: { type: 'boolean', description: 'Return only low-stock alerts' },
    },
  },
  inspect_accounting_reports: { type: 'object', properties: {} },
  list_crm_pipeline: {
    type: 'object',
    properties: {
      stage: { type: 'string', description: 'Optional stage filter (new, qualified, proposal, won, lost)' },
    },
  },
  update_crm_lead_stage: {
    type: 'object',
    properties: {
      lead_id: { type: 'string', description: 'CRM lead UUID (if known)' },
      title: { type: 'string', description: 'Lead title/name to match' },
      stage: { type: 'string', enum: ['new', 'qualified', 'proposal', 'negotiation', 'won', 'lost'] },
      note: { type: 'string', description: 'Optional update note' },
    },
    required: ['stage'],
  },
  inspect_people_hr: { type: 'object', properties: {} },
  inspect_procurement: { type: 'object', properties: {} },
  inspect_support_and_marketing: { type: 'object', properties: {} },
  list_work_and_calendar: { type: 'object', properties: {} },
  schedule_meeting: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'Meeting title' },
      starts_at: { type: 'string', description: 'ISO 8601 start date/time' },
      duration_minutes: { type: 'integer', description: 'Duration in minutes (default 45)' },
      location: { type: 'string', description: 'Meeting room or link' },
    },
    required: ['title'],
  },
  create_project: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'Project name' },
      description: { type: 'string', description: 'Project scope/description' },
    },
    required: ['name'],
  },
  create_task: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'Task title' },
      description: { type: 'string', description: 'Task instructions' },
      priority: { type: 'string', enum: ['low', 'normal', 'high', 'urgent'] },
    },
    required: ['title'],
  },
  create_customer: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'Customer full name or company' },
      email: { type: 'string', description: 'Customer email address' },
      phone: { type: 'string', description: 'Customer phone number' },
    },
    required: ['name'],
  },
  create_crm_lead: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'Deal or lead title' },
      customer_name: { type: 'string', description: 'Prospect or company name' },
      value_minor: { type: 'integer', description: 'Estimated deal value in minor units (cents)' },
    },
    required: ['title'],
  },
  create_draft_invoice: {
    type: 'object',
    properties: {
      customer_name: { type: 'string', description: 'Customer name' },
      amount_minor: { type: 'integer', description: 'Invoice amount in minor units (e.g. 500000 for 5,000.00)' },
      description: { type: 'string', description: 'Line item description' },
    },
    required: ['customer_name', 'amount_minor'],
  },
  record_expense: {
    type: 'object',
    properties: {
      category: { type: 'string', description: 'Expense category (e.g. Rent, Utilities, Supplies, Travel)' },
      amount_minor: { type: 'integer', description: 'Expense amount in minor units (cents)' },
      description: { type: 'string', description: 'Expense description' },
    },
    required: ['category', 'amount_minor'],
  },
  create_obligation: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'Upcoming bill or obligation title' },
      amount_minor: { type: 'integer', description: 'Obligation amount in minor units' },
      due_date: { type: 'string', description: 'YYYY-MM-DD due date' },
    },
    required: ['title', 'amount_minor'],
  },
  create_sales_quotation: {
    type: 'object',
    properties: {
      customer_name: { type: 'string' },
      title: { type: 'string' },
      amount_minor: { type: 'integer' },
    },
    required: ['customer_name', 'amount_minor'],
  },
  create_inventory_product: {
    type: 'object',
    properties: {
      name: { type: 'string' },
      sku: { type: 'string' },
      sale_price_minor: { type: 'integer' },
    },
    required: ['name'],
  },
  create_support_ticket: {
    type: 'object',
    properties: {
      subject: { type: 'string' },
      customer_name: { type: 'string' },
      priority: { type: 'string', enum: ['low', 'normal', 'high', 'urgent'] },
      description: { type: 'string' },
    },
    required: ['subject'],
  },
  create_marketing_campaign: {
    type: 'object',
    properties: {
      name: { type: 'string' },
      channel: { type: 'string', enum: ['email', 'sms', 'social', 'event'] },
      audience_segment: { type: 'string' },
    },
    required: ['name'],
  },
  post_channel_message: {
    type: 'object',
    properties: {
      channel: { type: 'string', description: 'Channel slug (e.g. announcements, general)' },
      body: { type: 'string', description: 'Message content to post' },
    },
    required: ['channel', 'body'],
  },
  create_document: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'Document title' },
      content: { type: 'string', description: 'Full text/markdown document content' },
      description: { type: 'string', description: 'Short summary description' },
    },
    required: ['title', 'content'],
  },
  send_workspace_reply: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      message: { type: 'string' },
    },
    required: ['message'],
  },
  analyze_personal_finances: { type: 'object', properties: {} },
  inspect_personal_activity: { type: 'object', properties: {} },
  record_personal_income: {
    type: 'object',
    properties: {
      source: { type: 'string', description: 'Income source (e.g. Salary, Consulting, Dividend)' },
      amount_minor: { type: 'integer', description: 'Income amount in minor units (cents)' },
      note: { type: 'string' },
    },
    required: ['source', 'amount_minor'],
  },
  manage_personal_budget: {
    type: 'object',
    properties: {
      category: { type: 'string', description: 'Budget category (e.g. Groceries, Transport, Rent, Utilities)' },
      monthly_limit_minor: { type: 'integer', description: 'Monthly limit in minor units (cents)' },
    },
    required: ['category', 'monthly_limit_minor'],
  },
  inspect_linked_developer_workspace: { type: 'object', properties: {} },
  inspect_developer_diagnostics: { type: 'object', properties: {} },
  inspect_linked_personal_summary: { type: 'object', properties: {} },
  create_developer_application: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'Sandbox application name' },
    },
    required: ['name'],
  },
  workspace_help: {
    type: 'object',
    properties: {
      intent: { type: 'string', enum: ['greeting', 'thanks', 'help'] },
    },
  },
  update_or_cancel_meeting: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['cancel', 'reschedule'], description: 'Whether to cancel or reschedule the meeting' },
      title: { type: 'string', description: 'Title or keyword matching the meeting' },
      starts_at: { type: 'string', description: 'New ISO 8601 start time when rescheduling' },
      duration_minutes: { type: 'integer', description: 'New duration in minutes' },
    },
    required: ['action'],
  },
  complete_work_task: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'Title or keyword matching the Work task' },
      stage: { type: 'string', description: 'Target board stage (default Complete)' },
    },
  },
};

export function buildLlmToolDeclarations(tools: AgentToolDefinition[]): LlmToolDeclaration[] {
  return tools.map((t) => ({
    name: t.id,
    description: `${t.name}: ${t.description} [${t.access_kind === 'write' ? 'WRITE' : 'READ'}]`,
    parameters: TOOL_PARAM_SCHEMAS[t.id] || {
      type: 'object',
      properties: {
        name: { type: 'string' },
        title: { type: 'string' },
        query: { type: 'string' },
      },
    },
  }));
}
