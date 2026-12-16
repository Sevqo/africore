import { useEffect, useState, type FormEvent } from 'react';
import { Field } from '../accounts/AccountUI';

type Call = (suffix: string, method?: string, body?: unknown) => Promise<any>;

const EVENT_GROUPS: Array<{ label: string; events: string[] }> = [
  {
    label: 'AfriCore Pay & Payments',
    events: [
      'pay.intent.created',
      'pay.intent.succeeded',
      'pay.intent.failed',
      'pay.intent.requires_review',
      'pay.dispute.opened',
      'payment.succeeded',
      'payment.failed',
    ],
  },
  {
    label: 'Invoices, Orders & Fulfillment',
    events: [
      'invoice.issued',
      'invoice.paid',
      'invoice.overdue',
      'shipment.shipped',
      'shipment.delivered',
      'delivery.confirmed',
    ],
  },
  {
    label: 'Protected Payments, Data & Trust',
    events: [
      'protected_payment.payment_confirmed',
      'protected_payment.disputed',
      'protected_payment.release_confirmed',
      'data.sync_completed',
      'reconciliation.exception_created',
      'webhook.test',
    ],
  },
];

export function WebhooksConsole({ call, manager }: { call: Call; manager?: boolean }) {
  const [data, setData] = useState<{ data: any[]; deliveries: any[] }>({
    data: [],
    deliveries: [],
  });
  const [selectedEvents, setSelectedEvents] = useState<string[]>([
    'pay.intent.succeeded',
    'invoice.issued',
    'payment.succeeded',
  ]);
  const [expandedDelivery, setExpandedDelivery] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);

  async function run(fn: () => Promise<any>, success: string) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await fn();
      if (result?.secret) setSecret(result.secret);
      setNotice(success);
      setRevision((value) => value + 1);
      return result;
    } catch (e) {
      setError((e as Error).message);
      return null;
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!manager) return;
    let live = true;
    call('/webhooks')
      .then((result) => {
        if (live) setData({ data: result.data || [], deliveries: result.deliveries || [] });
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [manager, revision]);

  function toggleEvent(ev: string) {
    setSelectedEvents((cur) =>
      cur.includes(ev) ? cur.filter((x) => x !== ev) : [...cur, ev],
    );
  }

  if (!manager)
    return (
      <section className="panel">
        <h2>Webhooks</h2>
        <p>
          Webhook configuration is available to workspace owners and administrators. Delivery
          history and signing secrets are never shown to read-only members.
        </p>
      </section>
    );

  return (
    <div className="service-marketplace">
      <section className="panel" style={{ marginBottom: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h2 style={{ margin: 0 }}>Webhooks &amp; Event Delivery</h2>
            <p style={{ margin: '4px 0 0', color: '#475569', fontSize: 13 }}>
              Receive HMAC-SHA256 signed event notifications (AfriCore-Signature: t=...,v1=...) across AfriCore Pay, Invoicing, Fulfillment, Data, and Trust.
            </p>
          </div>
          <span className="badge" style={{ background: '#ecfdf5', color: '#166534' }}>
            {data.data.length} active endpoint{data.data.length === 1 ? '' : 's'}
          </span>
        </div>
      </section>
      {error && <p className="alert error" role="alert">{error}</p>}
      {notice && <p className="alert" role="status">{notice}</p>}
      {secret && (
        <section className="panel">
          <h2>Signing secret</h2>
          <pre className="account-code">{secret}</pre>
          <p>
            Store this now. It is shown only on creation or rotation. Verify{' '}
            <code>AfriCore-Signature</code> with HMAC-SHA256.
          </p>
          <button className="secondary-button" onClick={() => setSecret('')}>
            I have stored it
          </button>
        </section>
      )}
      <form
        className="panel"
        onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          const formElement = event.currentTarget;
          const form = new FormData(formElement);
          if (!selectedEvents.length) {
            setError('Select at least one event subscription.');
            return;
          }
          run(
            () =>
              call('/webhooks', 'POST', {
                url: form.get('url'),
                subscriptions: selectedEvents,
              }),
            'Webhook endpoint created.',
          ).then((ok) => {
            if (ok) formElement.reset();
          });
        }}
      >
        <h2>Add endpoint</h2>
        <Field label="Public HTTPS destination">
          <input
            name="url"
            type="url"
            required
            placeholder="https://hooks.your-domain.com/africore"
          />
        </Field>
        <div style={{ margin: '10px 0' }}>
          <strong style={{ fontSize: 13 }}>Event subscriptions ({selectedEvents.length} selected)</strong>
          {EVENT_GROUPS.map((g) => (
            <div key={g.label} style={{ marginTop: 8 }}>
              <div style={{ fontSize: 12, color: '#64748b', marginBottom: 4 }}>{g.label}</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {g.events.map((ev) => {
                  const active = selectedEvents.includes(ev);
                  return (
                    <button
                      type="button"
                      key={ev}
                      className={active ? 'button' : 'secondary-button'}
                      style={{ fontSize: 12, padding: '4px 10px' }}
                      onClick={() => toggleEvent(ev)}
                    >
                      {active ? '✓ ' : '+ '}
                      {ev}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
        <button className="button" disabled={busy}>
          Create endpoint
        </button>
      </form>
      <section className="panel">
        <h2>Endpoints</h2>
        {data.data.map((endpoint) => {
          const subs = Array.isArray(endpoint.subscriptions)
            ? endpoint.subscriptions
            : (() => {
                try {
                  return JSON.parse(endpoint.subscriptions || '[]');
                } catch {
                  return [];
                }
              })();
          return (
            <article className="account-record" key={endpoint.id}>
              <strong>{endpoint.url}</strong>
              <span>
                {endpoint.environment} · {subs.join(', ')}
              </span>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
                <button
                  className="secondary-button"
                  disabled={busy}
                  onClick={() =>
                    run(
                      () => call('/webhooks/' + endpoint.id + '/test', 'POST', {}),
                      'Signed webhook.test ping dispatched.',
                    )
                  }
                >
                  Send Test Ping
                </button>
                <button
                  className="secondary-button"
                  disabled={busy}
                  onClick={() =>
                    run(
                      () => call('/webhooks/' + endpoint.id + '/rotate', 'POST', {}),
                      'Signing secret rotated.',
                    )
                  }
                >
                  Rotate secret
                </button>
                <button
                  className="secondary-button"
                  disabled={busy}
                  onClick={() =>
                    run(
                      () => call('/webhooks/' + endpoint.id, 'DELETE', {}),
                      'Webhook endpoint deleted.',
                    )
                  }
                >
                  Delete
                </button>
              </div>
            </article>
          );
        })}
        {!data.data.length && <p>No webhook endpoints yet.</p>}
        <button
          className="secondary-button"
          disabled={busy}
          onClick={() =>
            run(() => call('/webhooks/process', 'POST', {}), 'Queued deliveries processed.')
          }
        >
          Process queued deliveries
        </button>
      </section>
      <section className="panel">
        <h2>Delivery history &amp; payload inspector</h2>
        {data.deliveries.map((delivery) => (
          <article className="account-record" key={delivery.id}>
            <strong>
              {delivery.event_type} · {delivery.status}
            </strong>
            <span>
              Attempts {delivery.attempts}
              {delivery.last_error ? ' · ' + delivery.last_error : ''}
            </span>
            <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
              <button
                className="secondary-button"
                onClick={() =>
                  setExpandedDelivery(expandedDelivery === delivery.id ? null : delivery.id)
                }
              >
                {expandedDelivery === delivery.id ? 'Hide payload' : 'Inspect payload'}
              </button>
              <button
                className="secondary-button"
                disabled={busy}
                onClick={() =>
                  run(
                    () => call('/deliveries/' + delivery.id + '/replay', 'POST', {}),
                    'Delivery queued for replay.',
                  )
                }
              >
                Replay
              </button>
            </div>
            {expandedDelivery === delivery.id && delivery.payload && (
              <pre className="account-code" style={{ marginTop: 8, maxHeight: 220, overflow: 'auto' }}>
                {(() => {
                  try {
                    return JSON.stringify(JSON.parse(delivery.payload), null, 2);
                  } catch {
                    return String(delivery.payload);
                  }
                })()}
              </pre>
            )}
          </article>
        ))}
        {!data.deliveries.length && <p>No webhook deliveries recorded yet.</p>}
      </section>
    </div>
  );
}
