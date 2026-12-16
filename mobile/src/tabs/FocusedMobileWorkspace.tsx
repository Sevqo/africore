import { useEffect, useState, type FormEvent } from 'react';
import {
  Bot,
  Code2,
  Home,
  KeyRound,
  LogOut,
  Monitor,
  Moon,
  Plus,
  Receipt,
  Settings,
  Sun,
  Wallet,
  Webhook,
} from 'lucide-react';
import type { OrgApi } from '../lib/api';
import {
  formatMoney,
  formatShortDate,
  parseMoneyInput,
  SUPPORTED_CURRENCIES,
  todayISO,
} from '../lib/format';
import type { ThemeMode } from '../lib/theme';
import type { FontSizeMode } from '../lib/font-size';
import { switchToDesktop } from '../lib/router';
import { BottomSheet } from '../components/BottomSheet';
import { StatusPill } from '../components/StatusPill';
import { AgentTab } from './AgentTab';

type PersonalTab = 'home' | 'money' | 'clients' | 'agent' | 'settings';
type DevTab = 'home' | 'api' | 'events' | 'agent' | 'settings';

export function FocusedMobileWorkspace({
  workspace,
  api,
  scope,
  currency,
  environment,
  onEnvironmentChange,
  themeMode,
  onThemeChange,
  fontSize,
  onFontSizeChange,
  onSignOut,
  onOpenWorkspaces,
  userEmail,
}: {
  workspace: any;
  api: OrgApi;
  scope: string;
  currency: string;
  environment: 'sandbox' | 'production';
  onEnvironmentChange: (env: 'sandbox' | 'production') => void;
  themeMode: ThemeMode;
  onThemeChange: (m: ThemeMode) => void;
  fontSize: FontSizeMode;
  onFontSizeChange: (s: FontSizeMode) => void;
  onSignOut: () => void;
  onOpenWorkspaces: () => void;
  userEmail: string;
}) {
  const isPersonal = workspace.kind === 'personal';
  const [tab, setTab] = useState<PersonalTab | DevTab>('home');
  const [summary, setSummary] = useState<any>(null);
  const [income, setIncome] = useState<any[]>([]);
  const [expenses, setExpenses] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [keys, setKeys] = useState<any[]>([]);
  const [apps, setApps] = useState<any[]>([]);
  const [obligations, setObligations] = useState<any[]>([]);
  const [webhooks, setWebhooks] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [createOpen, setCreateOpen] = useState<'income' | 'expense' | 'obligation' | 'key' | null>(null);
  const [createdSecret, setCreatedSecret] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    if (isPersonal) {
      Promise.allSettled([
        api('/personal-summary'),
        api('/personal-income'),
        api('/expenses'),
        api('/records/invoices?limit=30'),
        api('/obligations'),
      ]).then(([sum, inc, exp, inv, obs]) => {
        if (!alive) return;
        if (sum.status === 'fulfilled') setSummary(sum.value);
        if (inc.status === 'fulfilled') setIncome(inc.value?.data || []);
        if (exp.status === 'fulfilled') setExpenses(exp.value?.data || []);
        if (inv.status === 'fulfilled') setInvoices(inv.value?.data || []);
        if (obs.status === 'fulfilled') setObligations(obs.value?.data || []);
        setLoading(false);
      });
    } else {
      Promise.allSettled([
        api('/credentials'),
        api('/webhooks'),
        api('/request-logs'),
        api('/records/applications?limit=30'),
      ]).then(([kRes, wRes, lRes, aRes]) => {
        if (!alive) return;
        if (kRes.status === 'fulfilled') setKeys(kRes.value?.data || []);
        if (wRes.status === 'fulfilled') setWebhooks(wRes.value?.data || []);
        if (lRes.status === 'fulfilled') setLogs(lRes.value?.data || []);
        if (aRes.status === 'fulfilled') setApps(aRes.value?.data || []);
        setLoading(false);
      });
    }
    return () => {
      alive = false;
    };
  }, [scope, isPersonal, revision]);

  async function handleCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    const fd = Object.fromEntries(new FormData(e.currentTarget));
    const cur = String(fd.currency || currency);
    try {
      if (createOpen === 'income') {
        await api('/personal-income', 'POST', {
          description: String(fd.description || '').trim(),
          amount_minor: parseMoneyInput(String(fd.amount || '0'), cur),
          currency: cur,
          occurred_on: String(fd.occurred_on || todayISO()),
        });
        setNotice('Income recorded.');
      } else if (createOpen === 'expense') {
        await api('/expenses', 'POST', {
          description: String(fd.description || '').trim(),
          category: String(fd.category || 'personal'),
          amount_minor: parseMoneyInput(String(fd.amount || '0'), cur),
          currency: cur,
          occurred_on: String(fd.occurred_on || todayISO()),
        });
        setNotice('Expense recorded.');
      } else if (createOpen === 'obligation') {
        await api('/obligations', 'POST', {
          description: String(fd.description || '').trim(),
          amount_minor: parseMoneyInput(String(fd.amount || '0'), cur),
          currency: cur,
          next_due_date: String(fd.occurred_on || todayISO()),
          recurrence: String(fd.recurrence || 'monthly'),
          category: 'personal',
        });
        setNotice('Recurring bill scheduled.');
      } else if (createOpen === 'key') {
        let appId = apps[0]?.id as string | undefined;
        if (!appId) {
          const createdApp = await api('/records/applications', 'POST', {
            name: String(fd.name || 'Mobile Integration').trim(),
            description: 'Created from AfriCore Mobile',
          });
          appId = createdApp?.id;
        }
        const res = await api('/credentials', 'POST', {
          application_id: appId,
          scopes: ['read', 'finance', 'operations'],
        });
        setCreatedSecret(res?.key || res?.token || res?.secret || '');
        setNotice('API key generated. Copy it now — shown once.');
      }
      setCreateOpen(null);
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const totalIncome = income.reduce((s, r) => s + Number(r.amount_minor || 0), 0);
  const totalExpenses = expenses.reduce((s, r) => s + Number(r.amount_minor || 0), 0);

  return (
    <>
      <main className={`m-main${tab === 'agent' ? ' is-agent' : ''}`}>
        {notice && <div className="m-alert is-success">{notice}</div>}
        {error && <div className="m-alert is-error">{error}</div>}

        {createdSecret && (
          <div className="m-hero-card" style={{ gap: 6 }}>
            <span className="m-section-title">New API Credential (Shown Once)</span>
            <code className="mono" style={{ fontSize: 12, wordBreak: 'break-all' }}>
              {createdSecret}
            </code>
          </div>
        )}

        {tab === 'home' && isPersonal && (
          <>
            <section className="m-hero-card">
              <div className="m-hero-label">Personal Cash Position · {currency}</div>
              <div className="m-hero-amount">
                {loading
                  ? '···'
                  : formatMoney(
                      summary?.net_minor ?? totalIncome - totalExpenses,
                      currency,
                    )}
              </div>
              <div className="m-hero-stats" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
                <div className="m-hero-stat">
                  <span className="m-hero-stat-label">Income</span>
                  <span className="m-hero-stat-val">{formatMoney(totalIncome, currency)}</span>
                </div>
                <div className="m-hero-stat">
                  <span className="m-hero-stat-label">Expenses</span>
                  <span className="m-hero-stat-val">{formatMoney(totalExpenses, currency)}</span>
                </div>
              </div>
            </section>
            <div className="m-pill-row">
              <button
                type="button"
                className="m-action-pill"
                onClick={() => setCreateOpen('income')}
              >
                <Plus size={13} /> Log Income
              </button>
              <button
                type="button"
                className="m-action-pill"
                onClick={() => setCreateOpen('expense')}
              >
                <Plus size={13} /> Log Expense
              </button>
            </div>
          </>
        )}

        {tab === 'money' && isPersonal && (
          <>
            <div className="m-pill-row">
              <button type="button" className="m-action-pill" onClick={() => setCreateOpen('income')}>
                <Plus size={13} /> Income
              </button>
              <button type="button" className="m-action-pill" onClick={() => setCreateOpen('expense')}>
                <Plus size={13} /> Expense
              </button>
              <button type="button" className="m-action-pill" onClick={() => setCreateOpen('obligation')}>
                <Plus size={13} /> Recurring Bill
              </button>
            </div>
            {obligations.length > 0 && (
              <>
                <h3 className="m-section-title">Subscriptions &amp; recurring bills · {obligations.length}</h3>
                <div className="m-flat-list">
                  {obligations.map((ob) => (
                    <div key={ob.id} className="m-flat-row">
                      <div className="m-row-main">
                        <div className="m-row-title">{ob.description}</div>
                        <div className="m-row-sub">
                          {formatMoney(ob.amount_minor, ob.currency || currency)} · {ob.recurrence} · Due {formatShortDate(ob.next_due_date)}
                        </div>
                      </div>
                      {ob.status === 'active' && (
                        <button
                          type="button"
                          className="m-btn m-btn-secondary m-btn-sm"
                          onClick={async () => {
                            try {
                              await api(`/obligations/${ob.id}/fulfill`, 'POST', {
                                action: 'fulfill',
                                record_expense: true,
                                allow_early: true,
                              });
                              setNotice('Bill paid and logged to expenses.');
                              setRevision((n) => n + 1);
                            } catch (err) {
                              setError((err as Error).message);
                            }
                          }}
                        >
                          Pay
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}
            <h3 className="m-section-title">Recent income</h3>
            <div className="m-flat-list">
              {income.map((r) => (
                <div key={r.id} className="m-flat-row">
                  <div className="m-row-main">
                    <div className="m-row-title">{r.description}</div>
                    <div className="m-row-sub">{formatShortDate(r.occurred_on)}</div>
                  </div>
                  <span className="m-row-amount" style={{ color: 'var(--accent-fg)' }}>
                    +{formatMoney(r.amount_minor, r.currency || currency)}
                  </span>
                </div>
              ))}
              {income.length === 0 && <div className="m-empty">No income logged yet.</div>}
            </div>
            <h3 className="m-section-title">Recent expenses</h3>
            <div className="m-flat-list">
              {expenses.map((r) => (
                <div key={r.id} className="m-flat-row">
                  <div className="m-row-main">
                    <div className="m-row-title">{r.description}</div>
                    <div className="m-row-sub">{formatShortDate(r.occurred_on)}</div>
                  </div>
                  <span className="m-row-amount">
                    -{formatMoney(r.amount_minor, r.currency || currency)}
                  </span>
                </div>
              ))}
              {expenses.length === 0 && <div className="m-empty">No expenses logged yet.</div>}
            </div>
          </>
        )}

        {tab === 'clients' && isPersonal && (
          <div className="m-flat-list">
            {invoices.map((inv) => (
              <div key={inv.id} className="m-flat-row">
                <div className="m-row-main">
                  <div className="m-row-title">{inv.number || 'Invoice'}</div>
                  <div className="m-row-sub">{inv.customer_name || formatShortDate(inv.due_date)}</div>
                </div>
                <div className="m-row-end">
                  <span className="m-row-amount">
                    {formatMoney(inv.total_minor, inv.currency || currency)}
                  </span>
                  <StatusPill status={inv.status} />
                </div>
              </div>
            ))}
            {invoices.length === 0 && <div className="m-empty">No client invoices yet.</div>}
          </div>
        )}

        {tab === 'home' && !isPersonal && (
          <section className="m-hero-card">
            <div className="m-hero-label">Developer Workspace</div>
            <div className="m-hero-amount">{keys.length} API Keys</div>
            <div className="m-hero-stats" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
              <div className="m-hero-stat">
                <span className="m-hero-stat-label">Webhooks</span>
                <span className="m-hero-stat-val">{webhooks.length}</span>
              </div>
              <div className="m-hero-stat">
                <span className="m-hero-stat-label">Recent API calls</span>
                <span className="m-hero-stat-val">{logs.length}</span>
              </div>
            </div>
          </section>
        )}

        {tab === 'api' && !isPersonal && (
          <>
            <button type="button" className="m-btn m-btn-primary m-btn-block" onClick={() => setCreateOpen('key')}>
              <Plus size={16} /> Generate Scoped API Key
            </button>
            <div className="m-flat-list">
              {keys.map((k) => (
                <div key={k.id} className="m-flat-row">
                  <div className="m-row-main">
                    <div className="m-row-title">{k.name || k.prefix || 'API Key'}</div>
                    <div className="m-row-sub mono">{k.prefix || String(k.id).slice(0, 10)}</div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    {!k.revoked_at && (
                      <button
                        type="button"
                        className="m-btn m-btn-ghost m-btn-sm"
                        onClick={async () => {
                          try {
                            await api(`/credentials/${k.id}`, 'DELETE', {});
                            setNotice('API key revoked.');
                            setRevision((n) => n + 1);
                          } catch (err) {
                            setError((err as Error).message);
                          }
                        }}
                      >
                        Revoke
                      </button>
                    )}
                    <StatusPill status={k.revoked_at ? 'cancelled' : 'active'} />
                  </div>
                </div>
              ))}
              {keys.length === 0 && <div className="m-empty">No API keys yet.</div>}
            </div>
          </>
        )}

        {tab === 'events' && !isPersonal && (
          <>
            <h3 className="m-section-title">Webhook endpoints</h3>
            <div className="m-flat-list">
              {webhooks.map((w) => (
                <div key={w.id} className="m-flat-row">
                  <div className="m-row-main">
                    <div className="m-row-title mono" style={{ fontSize: 13 }}>{w.url}</div>
                    <div className="m-row-sub">{formatShortDate(w.created_at)}</div>
                  </div>
                  <button
                    type="button"
                    className="m-btn m-btn-secondary m-btn-sm"
                    onClick={async () => {
                      try {
                        await api(`/webhooks/${w.id}/test`, 'POST', {});
                        setNotice('Test webhook ping sent.');
                      } catch (err) {
                        setError((err as Error).message);
                      }
                    }}
                  >
                    Ping
                  </button>
                </div>
              ))}
              {webhooks.length === 0 && <div className="m-empty">No webhooks configured.</div>}
            </div>
            <h3 className="m-section-title">Recent request logs</h3>
            <div className="m-flat-list">
              {logs.slice(0, 20).map((l) => (
                <div key={l.id} className="m-flat-row">
                  <div className="m-row-main">
                    <div className="m-row-title mono" style={{ fontSize: 12.5 }}>
                      {l.method} {l.route}
                    </div>
                    <div className="m-row-sub">{formatShortDate(l.created_at)}</div>
                  </div>
                  <StatusPill
                    status={l.status_code < 400 ? 'paid' : 'failed'}
                    label={String(l.status_code)}
                  />
                </div>
              ))}
            </div>
          </>
        )}

        {tab === 'agent' && (
          <AgentTab
            api={api}
            scope={scope}
            currency={currency}
            workspaceKind={isPersonal ? 'personal' : 'developer'}
            workspaceName={workspace.name || workspace.kind}
            onBack={() => setTab('home')}
          />
        )}

        {tab === 'settings' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <section className="m-section">
              <h3 className="m-section-title" style={{ marginBottom: 6 }}>Appearance</h3>
              <div className="m-pill-row">
                <button
                  type="button"
                  className={`m-action-pill${themeMode === 'dark' ? ' is-active' : ''}`}
                  onClick={() => onThemeChange('dark')}
                >
                  <Moon size={13} /> Dark
                </button>
                <button
                  type="button"
                  className={`m-action-pill${themeMode === 'light' ? ' is-active' : ''}`}
                  onClick={() => onThemeChange('light')}
                >
                  <Sun size={13} /> Light
                </button>
                <button
                  type="button"
                  className={`m-action-pill${themeMode === 'system' ? ' is-active' : ''}`}
                  onClick={() => onThemeChange('system')}
                >
                  <Monitor size={13} /> System
                </button>
              </div>
            </section>
            <section className="m-section">
              <h3 className="m-section-title" style={{ marginBottom: 6 }}>Text size</h3>
              <div className="m-pill-row" role="radiogroup" aria-label="Text size">
                {(
                  [
                    ['compact', 'Compact'],
                    ['default', 'Default'],
                    ['large', 'Large'],
                  ] as const
                ).map(([sizeId, label]) => (
                  <button
                    key={sizeId}
                    type="button"
                    role="radio"
                    aria-checked={fontSize === sizeId}
                    className={`m-action-pill${fontSize === sizeId ? ' is-active' : ''}`}
                    onClick={() => onFontSizeChange(sizeId)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </section>
            <div className="m-flat-list">
              <button type="button" className="m-flat-row" onClick={onOpenWorkspaces}>
                <div className="m-row-main">
                  <div className="m-row-title">Switch workspace</div>
                </div>
              </button>
              <button type="button" className="m-flat-row" onClick={() => switchToDesktop()}>
                <div className="m-row-main">
                  <div className="m-row-title">Open desktop platform</div>
                </div>
                <Monitor size={15} color="var(--fg-muted)" />
              </button>
              <div className="m-flat-row">
                <div className="m-row-main">
                  <div className="m-row-title">{userEmail || 'Signed in'}</div>
                  <div className="m-row-sub">Data mode: {environment}</div>
                </div>
                <button
                  type="button"
                  className="m-btn m-btn-secondary m-btn-sm"
                  onClick={() =>
                    onEnvironmentChange(environment === 'sandbox' ? 'production' : 'sandbox')
                  }
                >
                  Switch
                </button>
              </div>
              <button type="button" className="m-flat-row" onClick={onSignOut}>
                <div className="m-row-main">
                  <div className="m-row-title" style={{ color: 'var(--danger)' }}>Sign out</div>
                </div>
                <LogOut size={15} color="var(--danger)" />
              </button>
            </div>
          </div>
        )}
      </main>

      {tab !== 'agent' && (
        <>
          <div className="m-dock-fade" aria-hidden="true" />
          <div className="m-dock-wrap">
            <nav className="m-dock-pill" aria-label="Workspace navigation">
              {(isPersonal
                ? [
                    ['home', 'Home', Home],
                    ['money', 'Money', Wallet],
                    ['clients', 'Invoices', Receipt],
                    ['settings', 'More', Settings],
                  ]
                : [
                    ['home', 'Home', Home],
                    ['api', 'API Keys', KeyRound],
                    ['events', 'Events', Webhook],
                    ['settings', 'More', Code2],
                  ]
              ).map(([id, label, IconComp]: any) => (
                <button
                  key={id}
                  type="button"
                  className={`m-dock-btn${tab === id ? ' is-active' : ''}`}
                  aria-label={label}
                  onClick={() => setTab(id)}
                >
                  <IconComp size={18} strokeWidth={tab === id ? 2.15 : 1.75} />
                </button>
              ))}
            </nav>
            <button
              type="button"
              className="m-dock-fab"
              aria-label="Open AfriCore AI Agent"
              onClick={() => setTab('agent')}
            >
              <Bot size={18.5} strokeWidth={1.85} />
            </button>
          </div>
        </>
      )}

      <BottomSheet
        open={Boolean(createOpen)}
        title={
          createOpen === 'income'
            ? 'Log Income'
            : createOpen === 'expense'
              ? 'Log Expense'
              : createOpen === 'obligation'
                ? 'Schedule Recurring Bill'
                : 'New API Key'
        }
        onClose={() => setCreateOpen(null)}
      >
        <form onSubmit={handleCreate} style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
          {createOpen === 'key' ? (
            <label className="m-field">
              <span className="m-field-label">Application / Key label</span>
              <input className="m-input" name="name" placeholder="e.g. Mobile CI key" required />
            </label>
          ) : (
            <>
              <label className="m-field">
                <span className="m-field-label">Description</span>
                <input className="m-input" name="description" required />
              </label>
              <div className="m-form-row">
                <label className="m-field">
                  <span className="m-field-label">Amount</span>
                  <input className="m-input mono" name="amount" type="number" step="0.01" required />
                </label>
                <label className="m-field">
                  <span className="m-field-label">Currency</span>
                  <select className="m-select" name="currency" defaultValue={currency}>
                    {SUPPORTED_CURRENCIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="m-field">
                <span className="m-field-label">{createOpen === 'obligation' ? 'Next due date' : 'Date'}</span>
                <input className="m-input" name="occurred_on" type="date" defaultValue={todayISO()} />
              </label>
              {createOpen === 'obligation' && (
                <label className="m-field">
                  <span className="m-field-label">Recurrence</span>
                  <select className="m-select" name="recurrence" defaultValue="monthly">
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                    <option value="quarterly">Quarterly</option>
                    <option value="yearly">Yearly</option>
                  </select>
                </label>
              )}
            </>
          )}
          <button type="submit" className="m-btn m-btn-accent m-btn-block">
            Save
          </button>
        </form>
      </BottomSheet>
    </>
  );
}
