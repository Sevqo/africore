import { workflowControlInput, feedbackInput, approvalCancelInput } from './contracts';
import { financialSnapshot } from './intelligence';
import { all } from './store';
import { editAutomation } from './automation';
import { financialOperation } from '../finance/service';
import { get } from './store';
import { emit } from './events';
import { Router } from 'express';
import { z } from 'zod';
import { dbAll, dbGet, dbRun } from '../db';
import { access, route, fail, audit } from '../platform/auth';
import { now } from '../platform/crypto';
import { atomic } from './store';
import {
  createConversation,
  conversation,
  conversationMessages,
  conversationMessage,
} from './conversations';
import {
  importAuthorizedData,
  dataQuality,
  parseAuthorizedStatement,
  routeImportedOutflowsToExpenses,
} from './data-platform';
import { alertPolicy, intelligenceAlerts, evaluateIntelligenceAlerts } from './alerts';
import { trustAssessment } from '../trust/assessment';
export const connected = Router();
const key = (r: any) => z.string().min(8).max(150).parse(r.headers['idempotency-key']);
connected.get(
  '/organizations/:org/assistant/conversations',
  route(async (req, res) => {
    const a = await access(req);
    if (a.api) fail(403, 'A human session is required');
    res.json({
      data: await dbAll(
        'SELECT id,title,created_at,expires_at FROM ac_assistant_conversations WHERE org_id=? AND environment=? AND actor=? AND archived_at IS NULL AND expires_at>? ORDER BY created_at DESC,id DESC LIMIT 100',
        [a.org, a.environment, a.actor, now()],
      ),
    });
  }),
);
connected.post(
  '/organizations/:org/assistant/conversations',
  route(async (req, res) => res.status(201).json(await createConversation(await access(req)))),
);
connected.get(
  '/organizations/:org/assistant/conversations/:id/messages',
  route(async (req, res) =>
    res.json(await conversationMessages(await access(req), String(req.params.id))),
  ),
);
connected.post(
  '/organizations/:org/assistant/conversations/:id/messages',
  route(async (req, res) =>
    res.json(
      await conversationMessage(await access(req), String(req.params.id), req.body, key(req)),
    ),
  ),
);
connected.delete(
  '/organizations/:org/assistant/conversations/:id',
  route(async (req, res) => {
    const a = await access(req),
      id = String(req.params.id);
    await conversation(a, id);
    await dbRun('UPDATE ac_assistant_conversations SET archived_at=? WHERE id=? AND actor=?', [
      now(),
      id,
      a.actor,
    ]);
    await audit(a.org, a.actor, 'assistant.conversation_archived', id);
    res.json({
      archived: true,
      retention:
        'Content becomes inaccessible immediately; encrypted storage retention is 30 days. Backups may retain older copies.',
    });
  }),
);
connected.post(
  '/organizations/:org/assistant/conversations/:id/messages/:message/feedback',
  route(async (req, res) => {
    const a = await access(req);
    await conversation(a, String(req.params.id));
    const d = feedbackInput.parse(req.body),
      changed = await dbRun(
        'UPDATE ac_assistant_messages SET feedback=? WHERE id=? AND conversation_id=? AND org_id=? AND environment=? AND actor=?',
        [
          d.rating,
          String(req.params.message),
          String(req.params.id),
          a.org,
          a.environment,
          a.actor,
        ],
      );
    if (!changed.changes) fail(404, 'Message not found');
    res.json(d);
  }),
);
connected.get(
  '/organizations/:org/assistant/usage',
  route(async (req, res) => {
    const a = await access(req);
    if (a.api) fail(403, 'A human session is required');
    res.json({
      data: await dbAll(
        'SELECT provider,model,status,COUNT(*) AS requests,SUM(input_tokens) AS input_tokens,SUM(output_tokens) AS output_tokens FROM ac2_ai_usage WHERE org_id=? AND environment=? AND actor=? AND created_at>=? GROUP BY provider,model,status',
        [a.org, a.environment, a.actor, new Date().toISOString().slice(0, 7) + '-01T00:00:00'],
      ),
      cost_policy:
        'Conservative global USD 1 reservation per attempted explanation, retained after failure or timeout; this is a cap reservation, not an invoice or actual provider cost.',
    });
  }),
);
connected.get(
  '/organizations/:org/data/quality',
  route(async (req, res) => {
    const a = await access(req),
      p = z
        .object({
          limit: z.coerce.number().int().min(1).max(100).default(50),
          offset: z.coerce.number().int().min(0).max(100000).default(0),
        })
        .parse(req.query);
    res.json(await dataQuality(a, p.limit, p.offset));
  }),
);
connected.post(
  '/organizations/:org/data/imports',
  route(async (req, res) =>
    res
      .status(201)
      .json(await importAuthorizedData(await access(req, 'finance'), req.body, key(req))),
  ),
);
connected.post(
  '/organizations/:org/data/parse-statement',
  route(async (req, res) => {
    await access(req, 'finance');
    res.json(parseAuthorizedStatement(req.body));
  }),
);
connected.post(
  '/organizations/:org/data/route-expenses',
  route(async (req, res) => {
    const a = await access(req, 'finance');
    const limit = Number((req.body && req.body.limit) || 50);
    res.json(await routeImportedOutflowsToExpenses(a, limit));
  }),
);
connected.get(
  '/organizations/:org/intelligence/alerts',
  route(async (req, res) => res.json(await intelligenceAlerts(await access(req)))),
);
connected.put(
  '/organizations/:org/intelligence/alerts/policy',
  route(async (req, res) => {
    const a = await access(req, 'finance'),
      d = alertPolicy.parse(req.body);
    await dbRun(
      'INSERT INTO ac_intelligence_policies(org_id,environment,configuration,updated_at) VALUES (?,?,?,?) ON CONFLICT(org_id,environment) DO UPDATE SET configuration=excluded.configuration,updated_at=excluded.updated_at',
      [a.org, a.environment, JSON.stringify(d), now()],
    );
    await audit(a.org, a.actor, 'intelligence.alert_policy_updated');
    res.json(d);
  }),
);
connected.post(
  '/organizations/:org/intelligence/alerts/evaluate',
  route(async (req, res) =>
    res.json(await evaluateIntelligenceAlerts(await access(req, 'finance'))),
  ),
);
connected.patch(
  '/organizations/:org/intelligence/alerts/:id',
  route(async (req, res) => {
    const a = await access(req, 'finance'),
      d = z
        .object({ status: z.enum(['acknowledged', 'dismissed']) })
        .strict()
        .parse(req.body),
      r = await dbRun(
        'UPDATE ac_intelligence_alerts SET status=?,updated_at=? WHERE id=? AND org_id=? AND environment=?',
        [d.status, now(), String(req.params.id), a.org, a.environment],
      );
    if (!r.changes) fail(404, 'Alert not found');
    await audit(a.org, a.actor, 'intelligence.alert_' + d.status, String(req.params.id));
    res.json(d);
  }),
);
connected.get(
  '/organizations/:org/trust/assessment',
  route(async (req, res) => res.json(await trustAssessment(await access(req)))),
);

connected.put(
  '/organizations/:org/automations/:id/configuration',
  route(async (req, res) =>
    res.json(await editAutomation(await access(req, 'finance'), String(req.params.id), req.body)),
  ),
);
connected.get(
  '/organizations/:org/automations/:id/versions',
  route(async (req, res) => {
    const a = await access(req, 'finance');
    await get(a, String(req.params.id), 'automations');
    res.json({
      data: (
        await dbAll(
          'SELECT v.version,v.actor,u.email,p.display_name,v.configuration,v.created_at FROM ac_workflow_versions v LEFT JOIN ac_users u ON u.id=v.actor LEFT JOIN ac_profiles p ON p.user_id=v.actor WHERE v.workflow_id=? AND v.org_id=? AND v.environment=? ORDER BY v.version DESC',
          [String(req.params.id), a.org, a.environment],
        )
      ).map((r) => ({
        version: r.version,
        actor_name: r.display_name || r.email || (r.actor === 'stage2_worker' ? 'Automation worker' : 'Workspace member'),
        configuration: JSON.parse(r.configuration),
        created_at: r.created_at,
      })),
    });
  }),
);
connected.post(
  '/organizations/:org/automation-runs/:id/control',
  route(async (req, res) => {
    const a = await access(req, 'finance');
    if (a.api) fail(403, 'A human session is required');
    const id = String(req.params.id),
      d = workflowControlInput.parse(req.body);
    res.json(
      await financialOperation(a, 'automation.run.control:' + id, key(req), d, async () => {
        const run = await dbGet(
          'SELECT * FROM ac2_runs WHERE id=? AND org_id=? AND environment=?',
          [id, a.org, a.environment],
        );
        if (!run) fail(404, 'Run not found');
        const w = await get(a, run.workflow_id, 'automations');
        if (d.action === 'retry') {
          if (run.status !== 'dead_letter' || !w.enabled)
            fail(409, 'Repair and enable the failed workflow before retrying');
          const binding = await dbGet(
            'SELECT version FROM ac_workflow_run_versions WHERE run_id=?',
            [id],
          );
          if (binding && Number(binding.version) !== w.version)
            fail(
              409,
              'Configuration changed; wait for a new trigger rather than replaying old work',
            );
        } else if (run.status !== 'pending') fail(409, 'Only pending runs can be cancelled');
        await emit(a, 'automation.run_controlled', {
          id,
          action: d.action,
          previous_attempts: run.attempts,
          reason: d.reason,
        });
        await dbRun('UPDATE ac2_runs SET status=?,attempts=?,next_at=?,updated_at=? WHERE id=?', [
          d.action === 'retry' ? 'pending' : 'cancelled',
          d.action === 'retry' ? 0 : run.attempts,
          now(),
          now(),
          id,
        ]);
        await audit(a.org, a.actor, 'automation.run_' + d.action, id);
        return { id, status: d.action === 'retry' ? 'pending' : 'cancelled' };
      }),
    );
  }),
);

connected.get(
  '/organizations/:org/forecasts/evaluations',
  route(async (req, res) => {
    const a = await access(req),
      rows = (await all(a, 'forecast_snapshots')).slice(-25).reverse(),
      data = [];
    for (const row of rows) {
      const f = row.forecast,
        end = f.series.at(-1)?.date;
      if (!end || end >= new Date().toISOString().slice(0, 10)) {
        data.push({
          id: row.id,
          captured_at: row.captured_at,
          status: 'awaiting_observation_window',
          horizon: f.horizon,
          currency: f.currency,
        });
        continue;
      }
      const actual = await financialSnapshot(a, {
        currency: f.currency,
        from: f.series[0].date,
        to: end,
      });
      data.push({
        id: row.id,
        captured_at: row.captured_at,
        status: 'evaluated',
        currency: f.currency,
        horizon: f.horizon,
        predicted_net_minor: f.estimated_net_movement_minor,
        observed_net_minor: actual.totals.net_movement_minor,
        absolute_error_minor: Math.abs(
          f.estimated_net_movement_minor - actual.totals.net_movement_minor,
        ),
        limitations:
          'Prospectively stored forecast compared with covered records after its observation window. Later corrections may alter actuals; this is not a validated statistical confidence model.',
      });
    }
    res.json({
      data,
      method: 'prospective_forecast_snapshot_v1',
      empty_message:
        'Generate a forecast, then evaluate it after the observation window. Historical predictions are never invented.',
    });
  }),
);

connected.post(
  '/organizations/:org/approvals/:id/cancel',
  route(async (req, res) => {
    const a = await access(req, 'operations');
    if (a.api) fail(403, 'A human session is required');
    const id = String(req.params.id),
      d = approvalCancelInput.parse(req.body);
    res.json(
      await financialOperation(a, 'approval.cancel:' + id, key(req), d, async () => {
        const approval = await dbGet(
          'SELECT * FROM ac2_approvals WHERE id=? AND org_id=? AND environment=?',
          [id, a.org, a.environment],
        );
        if (!approval) fail(404, 'Approval not found');
        if (
          !['owner', 'admin', 'finance'].includes(a.role) &&
          approval.action !== 'stock_adjustment'
        )
          fail(403, 'Finance authority required for this review');
        if (a.actor !== approval.requester && !['owner', 'admin'].includes(a.role))
          fail(403, 'Requester or current administrator required');
        if (approval.status !== 'pending') fail(409, 'Approval is already closed');
        await dbRun(
          "UPDATE ac2_approvals SET status='cancelled',reason=?,decided_at=? WHERE id=?",
          [d.reason, now(), id],
        );
        await audit(a.org, a.actor, 'approval.cancelled', id);
        return { id, status: 'cancelled', executed: false };
      }),
    );
  }),
);
