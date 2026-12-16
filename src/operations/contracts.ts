import { workflowAction, workflowActions, workflowBranchFields } from '../common/workflow-policy';
export { workflowAction, selectedWorkflowAction } from '../common/workflow-policy';
import { z } from 'zod';
import { currencySchema, quantitySchema } from '../platform/domain';
export const minor = z.number().int().min(1).max(100000000000);
export const expenseCategories = [
  'stock',
  'rent',
  'payroll',
  'utilities',
  'delivery',
  'subscriptions',
  'groceries',
  'transport',
  'software',
  'health',
  'education',
  'entertainment',
  'other',
] as const;
export const expenseSchema = z
  .object({
    description: z.string().trim().min(1).max(300),
    amount_minor: minor,
    currency: currencySchema.default('KES'),
    occurred_on: z.string().date(),
    category: z.enum(expenseCategories).default('other'),
    transaction_id: z.string().max(100).optional(),
    obligation_id: z.string().uuid().optional(),
    supersedes_id: z.string().uuid().optional(),
    supplier: z.string().max(200).default(''),
    notes: z.string().max(3000).default(''),
    status: z.enum(['recorded', 'archived']).default('recorded'),
  })
  .strict();
export const obligationSchema = z
  .object({
    description: z.string().trim().min(1).max(300),
    amount_minor: minor,
    currency: currencySchema.default('KES'),
    next_due_date: z.string().date(),
    recurrence: z.enum(['once', 'weekly', 'biweekly', 'monthly', 'quarterly', 'yearly']),
    anchor_day: z.number().int().min(1).max(31).optional(),
    category: z.enum(expenseCategories).default('other'),
    supplier: z.string().max(200).default(''),
    timezone: z
      .string()
      .max(100)
      .default('Africa/Nairobi')
      .refine((v) => {
        try {
          new Intl.DateTimeFormat('en', { timeZone: v });
          return true;
        } catch {
          return false;
        }
      }, 'Invalid timezone'),
    reminder_days: z.number().int().min(0).max(30).default(3),
    status: z.enum(['active', 'paused', 'completed', 'cancelled']).default('active'),
  })
  .strict();
export const incomeCategories = [
  'salary',
  'freelance',
  'business',
  'rental',
  'dividends',
  'pension',
  'side_hustle',
  'allowance',
  'other',
] as const;
export const recurringIncomeSchema = z
  .object({
    description: z.string().trim().min(1).max(300),
    source: z.string().trim().max(200).default(''),
    amount_minor: minor,
    currency: currencySchema.default('KES'),
    next_pay_date: z.string().date(),
    recurrence: z.enum(['once', 'weekly', 'biweekly', 'monthly', 'quarterly', 'yearly']),
    anchor_day: z.number().int().min(1).max(31).optional(),
    category: z.enum(incomeCategories).default('salary'),
    timezone: z
      .string()
      .max(100)
      .default('Africa/Nairobi')
      .refine((v) => {
        try {
          new Intl.DateTimeFormat('en', { timeZone: v });
          return true;
        } catch {
          return false;
        }
      }, 'Invalid timezone'),
    status: z.enum(['active', 'paused', 'completed', 'cancelled']).default('active'),
  })
  .strict();
export const personalBudgetSchema = z
  .object({
    category: z.enum(expenseCategories),
    monthly_limit_minor: minor,
    currency: currencySchema.default('KES'),
  })
  .strict();
export const analyticsQuery = z.object({
  range: z.enum(['all']).optional(),
  currency: currencySchema.default('KES'),
  from: z.string().date().optional(),
  to: z.string().date().optional(),
  status: z.string().trim().min(1).max(40).optional(),
  source: z.enum(['orders', 'customers', 'crm', 'sales', 'inventory', 'financial', 'automations']).optional(),
});
export const forecastSchema = z
  .object({
    currency: currencySchema.default('KES'),
    horizon: z.union([z.literal(7), z.literal(30), z.literal(60), z.literal(90)]).default(30),
    scenario: z.enum(['expected', 'optimistic', 'conservative', 'custom']).default('expected'),
    collection_bps: z.number().int().min(0).max(10000).optional(),
    delay_days: z.number().int().min(0).max(120).optional(),
    outflow_bps: z.number().int().min(0).max(30000).optional(),
  })
  .strict();
export const automationTemplates = [
  {
    id: 'crm_stage_follow_up',
    name: 'Follow up a changed CRM stage',
    trigger: 'crm.stage_changed',
    category: 'crm',
    group: 'Business Events',
    required_services: ['crm'],
  },
  {
    id: 'invoice_review_task',
    name: 'Prepare an invoice review follow-up',
    trigger: 'invoice.issued',
    category: 'invoices',
    group: 'Business Events',
    required_services: ['invoicing'],
  },
  {
    id: 'customer_onboarding',
    name: 'Create customer onboarding task',
    trigger: 'customer.created',
    category: 'customers',
    group: 'Business Events',
    required_services: ['customers'],
  },
  {
    id: 'stock_replenishment',
    name: 'Prepare replenishment suggestion',
    trigger: 'inventory.reorder_needed',
    category: 'inventory',
    group: 'Business Events',
    required_services: ['inventory'],
  },
  {
    id: 'order_sync_review',
    name: 'Review confirmed-order synchronization',
    trigger: 'order.confirmed',
    category: 'orders',
    group: 'Business Events',
    required_services: ['orders'],
  },
  {
    id: 'obligation_due',
    name: 'Upcoming obligation reminder',
    trigger: 'schedule',
    category: 'cash_flow',
    group: 'Scheduled Conditions',
    required_services: ['cash_flow'],
  },
  {
    id: 'credential_expiry',
    name: 'Credential expiry reminder',
    trigger: 'schedule',
    category: 'security',
    group: 'Scheduled Conditions',
    required_services: ['credentials'],
  },
  {
    id: 'integration_failed',
    name: 'Failed integration notification',
    trigger: 'integration.sync_failed',
    category: 'integrations',
    group: 'Business Events',
    required_services: ['connect'],
  },
  {
    id: 'invoice_due_soon',
    name: 'Invoice due soon',
    trigger: 'schedule',
    category: 'invoices',
    group: 'Scheduled Conditions',
    required_services: ['invoicing'],
  },
  {
    id: 'invoice_overdue',
    name: 'Overdue invoice reminder',
    trigger: 'schedule',
    category: 'invoices',
    group: 'Scheduled Conditions',
    required_services: ['invoicing'],
  },
  {
    id: 'payment_confirmation',
    name: 'Payment confirmation',
    trigger: 'payment.succeeded',
    category: 'payments',
    group: 'Business Events',
    required_services: ['payments'],
  },
  {
    id: 'daily_summary',
    name: 'Daily transaction summary',
    trigger: 'schedule',
    category: 'payments',
    group: 'Scheduled Conditions',
    required_services: ['payments', 'intelligence'],
  },
  {
    id: 'weekly_cashflow',
    name: 'Weekly cash-flow review',
    trigger: 'schedule',
    category: 'cash_flow',
    group: 'Scheduled Conditions',
    required_services: ['cash_flow', 'intelligence'],
  },
  {
    id: 'reconciliation_exception',
    name: 'Reconciliation exception alert',
    trigger: 'reconciliation.exception_created',
    category: 'reconciliation',
    group: 'Business Events',
    required_services: ['reconciliation'],
  },
  {
    id: 'customer_follow_up',
    name: 'Customer payment follow-up',
    trigger: 'schedule',
    category: 'invoices',
    group: 'Scheduled Conditions',
    required_services: ['invoicing'],
  },
  {
    id: 'order_fulfillment',
    name: 'Order fulfillment update',
    trigger: 'shipment.shipped',
    category: 'orders',
    group: 'Business Events',
    required_services: ['fulfillment'],
  },
  {
    id: 'delivery_follow_up',
    name: 'Delivery confirmation follow-up',
    trigger: 'shipment.delivered',
    category: 'deliveries',
    group: 'Business Events',
    required_services: ['fulfillment'],
  },
  {
    id: 'payment_failed',
    name: 'Failed payment alert',
    trigger: 'payment.failed',
    category: 'payments',
    group: 'Business Events',
    required_services: ['payments'],
  },
  {
    id: 'pay_settlement_alert',
    name: 'AfriCore Pay settlement follow-up',
    trigger: 'pay.intent.succeeded',
    category: 'payments',
    group: 'Business Events',
    required_services: ['payments'],
  },
  {
    id: 'pay_radar_review',
    name: 'AfriCore Pay Radar review alert',
    trigger: 'pay.intent.requires_review',
    category: 'payments',
    group: 'Business Events',
    required_services: ['payments'],
  },
  {
    id: 'data_sync_notify',
    name: 'Data import reconciliation alert',
    trigger: 'data.sync_completed',
    category: 'integrations',
    group: 'Business Events',
    required_services: ['data'],
  },
] as const;
export const workflowBranch = z
  .object({
    conditions: z
      .array(
        z
          .object({
            field: z.enum(['stage', 'kind', 'currency', 'amount_minor']),
            operator: z.enum(['eq', 'gte', 'lte']),
            value: z.union([z.string().max(100), z.number().int().min(0).max(1e11)]),
          })
          .strict(),
      )
      .min(1)
      .max(8),
    action: z.enum([
      'in_app_notification',
      'create_crm_follow_up',
      'replenishment_suggestion',
      'create_work_task',
      'create_calendar_event',
      'skip',
    ]),
  })
  .strict();
export const automationSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    action_name: z.string().trim().max(100).default(''),
    notes: z.string().max(5000).default(''),
    template: z.enum(automationTemplates.map((t) => t.id) as [string, ...string[]]),
    enabled: z.boolean().default(false),
    conditions: z
      .object({
        currency: currencySchema.default('KES'),
        minimum_minor: z.number().int().min(0).max(100000000000).default(0),
        days_before_due: z.number().int().min(0).max(30).default(3),
      })
      .default({ currency: 'KES', minimum_minor: 0, days_before_due: 3 }),
    schedule: z
      .object({
        frequency: z.enum(['daily', 'weekly']).default('daily'),
        hour: z.number().int().min(0).max(23).default(9),
        timezone: z
          .string()
          .max(100)
          .default('Africa/Nairobi')
          .refine((v) => {
            try {
              new Intl.DateTimeFormat('en', { timeZone: v });
              return true;
            } catch {
              return false;
            }
          }, 'Invalid timezone'),
      })
      .default({ frequency: 'daily', hour: 9, timezone: 'Africa/Nairobi' }),
    branches: z.array(workflowBranch).max(10).default([]),
    fallback_action: z
      .enum([
        'in_app_notification',
        'create_crm_follow_up',
        'replenishment_suggestion',
        'create_work_task',
        'create_calendar_event',
        'skip',
      ])
      .optional(),
    retry_policy: z
      .object({
        max_attempts: z.number().int().min(1).max(5),
        base_delay_seconds: z.number().int().min(1).max(3600),
      })
      .strict()
      .default({ max_attempts: 3, base_delay_seconds: 2 }),
    delay_minutes: z.number().int().min(0).max(10080).default(0),
    action: z
      .enum([
        'in_app_notification',
        'create_crm_follow_up',
        'replenishment_suggestion',
        'create_work_task',
        'create_calendar_event',
      ])
      .optional(),
  })
  .strict()
  .superRefine((d, ctx) => {
    const allowed = workflowActions(d.template);
    for (const branch of d.branches)
      for (const condition of branch.conditions) {
        if (!workflowBranchFields(d.template).includes(condition.field))
          ctx.addIssue({
            code: 'custom',
            path: ['branches'],
            message: 'This source field is not supported by the selected trigger',
          });
        if (
          condition.field === 'amount_minor'
            ? typeof condition.value !== 'number'
            : typeof condition.value !== 'string' || condition.operator !== 'eq'
        )
          ctx.addIssue({
            code: 'custom',
            path: ['branches'],
            message: 'Use numeric amount comparisons or text equality',
          });
      }
    for (const action of [
      ...d.branches.map((b) => b.action),
      ...(d.fallback_action ? [d.fallback_action] : []),
    ])
      if (!allowed.includes(action))
        ctx.addIssue({
          code: 'custom',
          path: ['branches'],
          message: 'Branch actions must be supported by the selected template',
        });
    if (
      ['customer_onboarding', 'stock_replenishment', 'order_sync_review'].includes(d.template) &&
      d.conditions.minimum_minor !== 0
    )
      ctx.addIssue({
        code: 'custom',
        path: ['conditions', 'minimum_minor'],
        message: 'This event template has no monetary threshold; use zero',
      });
    if (d.action && d.action !== workflowAction(d.template))
      ctx.addIssue({
        code: 'custom',
        path: ['action'],
        message: 'The action must match its supported template',
      });
  });
export const evidenceSchema = z
  .object({
    statement: z.string().trim().min(5).max(3000),
    filename: z
      .string()
      .max(120)
      .regex(/^[a-zA-Z0-9 ._-]+$/)
      .optional(),
    content_type: z.enum(['text/plain', 'image/png', 'image/jpeg', 'application/pdf']).optional(),
    content_base64: z.string().max(350000).optional(),
  })
  .strict()
  .refine(
    (d) => !d.content_base64 || (!!d.filename && !!d.content_type),
    'File name and content type are required',
  );
export const shipmentSchema = z
  .object({
    order_id: z.string().uuid(),
    courier: z.enum(['manual', 'sandbox_courier']),
    tracking_reference: z.string().trim().min(2).max(150),
    items: z
      .array(
        z.object({
          item_index: z.number().int().min(0).max(99),
          quantity: quantitySchema,
        }),
      )
      .min(1)
      .max(100),
    estimated_delivery: z.string().date(),
    protected_sale_id: z.string().uuid().optional(),
  })
  .strict();
export const saleSchema = z
  .object({
    title: z.string().trim().min(2).max(200),
    description: z.string().max(2000).default(''),
    amount_minor: minor,
    currency: currencySchema.default('KES'),
    order_id: z.string().uuid().optional(),
    customer_id: z.string().uuid().optional(),
    delivery_terms: z.string().trim().min(10).max(2000),
    inspection_hours: z.number().int().min(1).max(168).default(48),
    cancellation_terms: z.string().min(10).max(2000),
    support_contact: z.string().min(5).max(200),
    buyer_access_days: z.number().int().min(1).max(30).default(14),
  })
  .strict();
export const disputeSchema = z
  .object({
    reason: z.enum([
      'not_delivered',
      'incorrect_item',
      'damaged_item',
      'missing_items',
      'delivery_disagreement',
      'payment_discrepancy',
      'contract_issue',
    ]),
    statement: z.string().trim().min(10).max(3000),
  })
  .strict();
export const assistantInput = z
  .object({
    question: z
      .string()
      .trim()
      .min(3)
      .max(1500)
      .refine(
        (v) =>
          !/\bsk-[A-Za-z0-9_-]{20,}|postgres(?:ql)?:\/\/|-----BEGIN [A-Z ]*PRIVATE KEY/.test(v),
        'Remove credentials and private keys before asking a question',
      ),
    currency: z.enum(['KES', 'USD', 'EUR', 'GBP', 'UGX', 'TZS', 'RWF']).default('KES'),
    tool: z
      .enum([
        'auto',
        'financial_summary',
        'receivables',
        'forecast',
        'reconciliation',
        'expenses',
        'obligations',
        'documentation',
      ])
      .default('financial_summary'),
    horizon: z.union([z.literal(7), z.literal(30), z.literal(60), z.literal(90)]).default(30),
    scenario: z.enum(['expected', 'optimistic', 'conservative', 'custom']).default('expected'),
    consent_to_provider: z.boolean().default(false),
  })
  .strict();

export const workflowEditInput = z
  .object({ expected_version: z.number().int().positive(), configuration: automationSchema })
  .strict();
export const workflowControlInput = z
  .object({ action: z.enum(['cancel', 'retry']), reason: z.string().trim().min(10).max(500) })
  .strict();
export const feedbackInput = z.object({ rating: z.enum(['helpful', 'not_helpful']) }).strict();
export const approvalCancelInput = z.object({ reason: z.string().trim().min(5).max(500) }).strict();
