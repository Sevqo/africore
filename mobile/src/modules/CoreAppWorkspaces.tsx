import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Calendar,
  Check,
  ChevronRight,
  Clock,
  Copy,
  Download,
  FileText,
  Folder,
  FolderKanban,
  Link2,
  LogIn,
  LogOut,
  Mail,
  MapPin,
  Phone,
  Plus,
  Search,
  Star,
  Upload,
  Users,
} from 'lucide-react';
import type { OrgApi } from '../lib/api';
import {
  formatMoney,
  formatShortDate,
  localIsoWithOffset,
  statusTone,
  todayISO,
} from '../lib/format';
import { BottomSheet } from '../components/BottomSheet';
import { StatusPill } from '../components/StatusPill';

function unwrap(row: any): any {
  if (!row || typeof row !== 'object') return {};
  return row.data && typeof row.data === 'object' ? { ...row.data, ...row, _data: row.data } : row;
}

function formatTimeRange(start?: string, end?: string, allDay?: boolean): string {
  if (!start) return '—';
  const s = new Date(start);
  if (Number.isNaN(s.getTime())) return String(start);
  const datePart = s.toLocaleDateString('en-KE', { weekday: 'short', day: 'numeric', month: 'short' });
  if (allDay) return `${datePart} · All day`;
  const startTime = s.toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit', hour12: false });
  if (!end) return `${datePart} · ${startTime}`;
  const e = new Date(end);
  if (Number.isNaN(e.getTime())) return `${datePart} · ${startTime}`;
  const endTime = e.toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit', hour12: false });
  return `${datePart} · ${startTime}–${endTime}`;
}

function formatFileSize(bytes?: number): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/* ============================================================================
 * 1. CALENDAR MOBILE WORKSPACE
 * ============================================================================ */
export function CalendarMobileView({
  api,
  scope,
}: {
  api: OrgApi;
  scope: string;
}) {
  const [segment, setSegment] = useState<'agenda' | 'appointments'>('agenda');
  const [timeFilter, setTimeFilter] = useState<'upcoming' | 'today' | 'all'>('upcoming');
  const [events, setEvents] = useState<any[]>([]);
  const [types, setTypes] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [selected, setSelected] = useState<any>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    const from = new Date(Date.now() - 60 * 86_400_000).toISOString();
    const to = new Date(Date.now() + 120 * 86_400_000).toISOString();

    Promise.allSettled([
      api(`/calendar/events?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
      api('/calendar/appointment-types'),
    ]).then(([evRes, typeRes]) => {
      if (!alive) return;
      if (evRes.status === 'fulfilled') {
        const list = (evRes.value?.data || []).slice().sort((a: any, b: any) => {
          const ta = Date.parse(a?.data?.start || a?.starts_at || a?.created_at || '');
          const tb = Date.parse(b?.data?.start || b?.starts_at || b?.created_at || '');
          return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
        });
        setEvents(list);
      } else {
        setError(evRes.reason?.message || 'Unable to load calendar events.');
      }
      if (typeRes.status === 'fulfilled') {
        setTypes(typeRes.value?.data || []);
      }
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [scope, revision]);

  async function createEvent(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const fd = Object.fromEntries(new FormData(e.currentTarget));
    const date = String(fd.date || todayISO());
    const startTime = String(fd.start_time || '09:00');
    const endTime = String(fd.end_time || '10:00');
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Nairobi';
    try {
      await api('/calendar/events', 'POST', {
        title: String(fd.title || '').trim(),
        start: localIsoWithOffset(date, startTime),
        end: localIsoWithOffset(date, endTime),
        all_day: false,
        timezone: tz,
        location: String(fd.location || '').trim() || undefined,
        description: String(fd.description || '').trim() || undefined,
      });
      setCreateOpen(false);
      setNotice('Event created.');
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function respondEvent(ev: any, response: 'accepted' | 'tentative' | 'declined') {
    setBusy(true);
    setError('');
    try {
      await api(`/calendar/events/${ev.series_id || ev.id}/respond`, 'POST', { response });
      setNotice(`RSVP updated to ${response}.`);
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function sharePublicLink(type: any) {
    setBusy(true);
    setError('');
    try {
      const res = await api(`/calendar/appointment-types/${type.id}/public-link`, 'POST', {});
      const token = res?.token || res?.public_token || type.public_token;
      const url = res?.url || (token ? `${window.location.origin}/book/${token}` : '');
      if (url && navigator.clipboard) {
        await navigator.clipboard.writeText(url).catch(() => {});
        setNotice(`Booking link copied: ${url}`);
      } else if (url) {
        setNotice(`Booking link active: ${url}`);
      } else {
        setNotice('Public booking link generated.');
      }
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const visibleEvents = useMemo(() => {
    const nowMs = Date.now();
    const todayStr = todayISO();
    return events.filter((ev) => {
      const start = String(ev?.data?.start || ev?.starts_at || '');
      if (timeFilter === 'today') return start.slice(0, 10) === todayStr;
      if (timeFilter === 'upcoming') {
        const ms = Date.parse(start);
        return !Number.isFinite(ms) || ms >= nowMs - 3600_000;
      }
      return true;
    });
  }, [events, timeFilter]);

  async function cancelEvent(ev: any) {
    setBusy(true);
    setError('');
    try {
      await api(`/calendar/events/${ev.series_id || ev.id}/cancel`, 'POST', {});
      setSelected(null);
      setNotice('Event cancelled.');
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <div className="m-pill-row" style={{ margin: 0, padding: 0 }}>
          <button
            type="button"
            className={`m-action-pill${segment === 'agenda' ? ' is-primary' : ''}`}
            onClick={() => setSegment('agenda')}
          >
            Events ({events.length})
          </button>
          <button
            type="button"
            className={`m-action-pill${segment === 'appointments' ? ' is-primary' : ''}`}
            onClick={() => setSegment('appointments')}
          >
            Appointments ({types.length})
          </button>
        </div>
        <button
          type="button"
          className="m-btn m-btn-primary m-btn-sm"
          onClick={() => setCreateOpen(true)}
        >
          <Plus size={14} /> Event
        </button>
      </div>

      {notice && <div className="m-alert is-success">{notice}</div>}
      {error && <div className="m-alert is-error">{error}</div>}

      {segment === 'agenda' && !loading && (
        <div className="m-pill-row">
          {(
            [
              ['upcoming', 'Upcoming'],
              ['today', 'Today'],
              ['all', 'All'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`m-action-pill${timeFilter === id ? ' is-primary' : ''}`}
              onClick={() => setTimeFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="m-skeleton" />
          <div className="m-skeleton" />
          <div className="m-skeleton" />
        </div>
      ) : segment === 'agenda' ? (
        visibleEvents.length === 0 ? (
          <div className="m-empty">
            <Calendar size={20} />
            <p className="m-empty-title">No {timeFilter === 'all' ? 'scheduled' : timeFilter} events</p>
            <span>Tap + Event to schedule a meeting or switch to All.</span>
          </div>
        ) : (
          <div className="m-flat-list">
            {visibleEvents.map((ev) => {
              const d = ev.data || ev;
              const title = d.title || d.name || 'Untitled event';
              const start = d.start || ev.starts_at;
              const end = d.end || ev.ends_at;
              const tone = statusTone(ev.status || 'active');
              return (
                <button
                  key={ev.id || ev.occurrence_key}
                  type="button"
                  className="m-flat-row"
                  onClick={() => setSelected(ev)}
                >
                  <div className="m-row-main">
                    <div className="m-row-title">{title}</div>
                    <div className="m-row-sub">
                      {formatTimeRange(start, end, Boolean(d.all_day))}
                      {d.location ? ` · ${d.location}` : ''}
                    </div>
                  </div>
                  <div className="m-row-end">
                    <span className="m-status-inline">
                      <span className={`m-status-dot tone-${tone}`} />
                      {String(ev.status || 'scheduled').replaceAll('_', ' ')}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )
      ) : types.length === 0 ? (
        <div className="m-empty">
          <Clock size={20} />
          <p className="m-empty-title">No appointment types yet</p>
          <span>Configure bookable appointment types in Calendar settings.</span>
        </div>
      ) : (
        <div className="m-flat-list">
          {types.map((t) => {
            const d = t.data || t;
            return (
              <div key={t.id} className="m-flat-row">
                <div className="m-row-main">
                  <div className="m-row-title">{d.name || 'Appointment'}</div>
                  <div className="m-row-sub">
                    {d.duration_minutes || 30} min · {d.timezone || 'Africa/Nairobi'}
                    {t.public_link_active ? ' · Public link active' : ''}
                  </div>
                </div>
                <div className="m-row-end" style={{ gap: 6 }}>
                  <button
                    type="button"
                    className="m-btn m-btn-secondary m-btn-sm"
                    disabled={busy}
                    onClick={() => void sharePublicLink(t)}
                  >
                    {t.public_link_active ? <Copy size={12} /> : <Link2 size={12} />}
                    {t.public_link_active ? 'Copy link' : 'Share'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <BottomSheet
        open={Boolean(selected)}
        title={selected?.data?.title || selected?.title || 'Event'}
        onClose={() => setSelected(null)}
      >
        {selected && (
          <>
            <div className="m-kv-list">
              <div className="m-kv-row">
                <span className="m-kv-label">When</span>
                <span className="m-kv-value">
                  {formatTimeRange(
                    selected.data?.start || selected.starts_at,
                    selected.data?.end || selected.ends_at,
                    Boolean(selected.data?.all_day),
                  )}
                </span>
              </div>
              {selected.data?.location && (
                <div className="m-kv-row">
                  <span className="m-kv-label">Location</span>
                  <span className="m-kv-value" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <MapPin size={12} /> {selected.data.location}
                  </span>
                </div>
              )}
              <div className="m-kv-row">
                <span className="m-kv-label">Status</span>
                <StatusPill status={selected.status || 'active'} />
              </div>
              {Array.isArray(selected.data?.attendees) && selected.data.attendees.length > 0 && (
                <div className="m-kv-row">
                  <span className="m-kv-label">Attendees</span>
                  <span className="m-kv-value">{selected.data.attendees.length} invited</span>
                </div>
              )}
            </div>
            {selected.data?.description && (
              <p style={{ margin: 0, color: 'var(--fg-secondary)', fontSize: 13.5, lineHeight: 1.5 }}>
                {selected.data.description}
              </p>
            )}
            {selected.status !== 'cancelled' && (
              <>
                <div className="m-pill-row">
                  <button
                    type="button"
                    className="m-action-pill"
                    disabled={busy}
                    onClick={() => void respondEvent(selected, 'accepted')}
                  >
                    <Check size={12} /> Accept
                  </button>
                  <button
                    type="button"
                    className="m-action-pill"
                    disabled={busy}
                    onClick={() => void respondEvent(selected, 'tentative')}
                  >
                    Tentative
                  </button>
                  <button
                    type="button"
                    className="m-action-pill"
                    disabled={busy}
                    onClick={() => void respondEvent(selected, 'declined')}
                  >
                    Decline
                  </button>
                </div>
                <button
                  type="button"
                  className="m-btn m-btn-danger m-btn-block"
                  disabled={busy}
                  onClick={() => void cancelEvent(selected)}
                >
                  Cancel Event
                </button>
              </>
            )}
          </>
        )}
      </BottomSheet>

      <BottomSheet open={createOpen} title="New Event" onClose={() => setCreateOpen(false)}>
        <form onSubmit={createEvent} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label className="m-field">
            <span className="m-field-label">Title</span>
            <input className="m-input" name="title" placeholder="e.g. Supplier review call" required />
          </label>
          <label className="m-field">
            <span className="m-field-label">Date</span>
            <input className="m-input" name="date" type="date" defaultValue={todayISO()} required />
          </label>
          <div className="m-form-row">
            <label className="m-field">
              <span className="m-field-label">Start</span>
              <input className="m-input" name="start_time" type="time" defaultValue="09:00" />
            </label>
            <label className="m-field">
              <span className="m-field-label">End</span>
              <input className="m-input" name="end_time" type="time" defaultValue="10:00" />
            </label>
          </div>
          <label className="m-field">
            <span className="m-field-label">Location (optional)</span>
            <input className="m-input" name="location" placeholder="Office or meeting link" />
          </label>
          <label className="m-field">
            <span className="m-field-label">Notes</span>
            <textarea className="m-textarea" name="description" placeholder="Agenda or details…" />
          </label>
          <button type="submit" className="m-btn m-btn-primary m-btn-block" disabled={busy}>
            {busy ? 'Saving…' : 'Schedule Event'}
          </button>
        </form>
      </BottomSheet>
    </>
  );
}

/* ============================================================================
 * 2. ACCOUNTING MOBILE WORKSPACE
 * ============================================================================ */
export function AccountingMobileView({
  api,
  scope,
  currency,
}: {
  api: OrgApi;
  scope: string;
  currency: string;
}) {
  const [segment, setSegment] = useState<'entries' | 'accounts' | 'report' | 'statements' | 'aging'>('entries');
  const [config, setConfig] = useState<any>(null);
  const [entries, setEntries] = useState<any[]>([]);
  const [report, setReport] = useState<any>(null);
  const [statements, setStatements] = useState<any>(null);
  const [aging, setAging] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedEntry, setSelectedEntry] = useState<any>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    Promise.allSettled([
      api('/accounting/configuration'),
      api('/accounting/entries?offset=0'),
      api(`/accounting/report?currency=${encodeURIComponent(currency)}`),
      api(`/accounting/statements?view=summary&currency=${encodeURIComponent(currency)}`),
      api(`/accounting/aging?currency=${encodeURIComponent(currency)}`),
    ]).then(([cfg, ent, rep, stmt, ag]) => {
      if (!alive) return;
      if (cfg.status === 'fulfilled') setConfig(cfg.value);
      if (ent.status === 'fulfilled') setEntries(ent.value?.data || ent.value?.entries || []);
      if (rep.status === 'fulfilled') setReport(rep.value);
      if (stmt.status === 'fulfilled') setStatements(stmt.value);
      if (ag.status === 'fulfilled') setAging(ag.value);
      if (cfg.status === 'rejected' && ent.status === 'rejected') {
        setError(cfg.reason?.message || 'Unable to load accounting ledger.');
      }
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [scope, currency]);

  const accounts: any[] = config?.accounts || [];

  return (
    <>
      <div className="m-pill-row">
        <button
          type="button"
          className={`m-action-pill${segment === 'entries' ? ' is-primary' : ''}`}
          onClick={() => setSegment('entries')}
        >
          Entries ({entries.length})
        </button>
        <button
          type="button"
          className={`m-action-pill${segment === 'statements' ? ' is-primary' : ''}`}
          onClick={() => setSegment('statements')}
        >
          P&L / Balance
        </button>
        <button
          type="button"
          className={`m-action-pill${segment === 'aging' ? ' is-primary' : ''}`}
          onClick={() => setSegment('aging')}
        >
          Aging
        </button>
        <button
          type="button"
          className={`m-action-pill${segment === 'accounts' ? ' is-primary' : ''}`}
          onClick={() => setSegment('accounts')}
        >
          Accounts ({accounts.length})
        </button>
        <button
          type="button"
          className={`m-action-pill${segment === 'report' ? ' is-primary' : ''}`}
          onClick={() => setSegment('report')}
        >
          Trial Balance
        </button>
      </div>

      {error && <div className="m-alert is-error">{error}</div>}

      {loading ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="m-skeleton" />
          <div className="m-skeleton" />
          <div className="m-skeleton" />
        </div>
      ) : segment === 'entries' ? (
        entries.length === 0 ? (
          <div className="m-empty">
            <p className="m-empty-title">No journal entries yet</p>
            <span>Posted and draft journal entries appear here.</span>
          </div>
        ) : (
          <div className="m-flat-list">
            {entries.map((entry) => {
              const d = unwrap(entry);
              const total =
                d.total_debit_minor ??
                (Array.isArray(d.lines)
                  ? d.lines.reduce((s: number, l: any) => s + Number(l.debit_minor || 0), 0)
                  : 0);
              return (
                <button
                  key={entry.id}
                  type="button"
                  className="m-flat-row"
                  onClick={() => setSelectedEntry(entry)}
                >
                  <div className="m-row-main">
                    <div className="m-row-title">
                      {d.reference || d.description || `Entry ${String(entry.id).slice(0, 8)}`}
                    </div>
                    <div className="m-row-sub">
                      {d.description ? `${d.description} · ` : ''}
                      {formatShortDate(d.entry_on || entry.created_at)}
                    </div>
                  </div>
                  <div className="m-row-end">
                    <span className="m-row-amount">
                      {formatMoney(total, d.currency || currency)}
                    </span>
                    <StatusPill status={entry.status || d.status} />
                  </div>
                </button>
              );
            })}
          </div>
        )
      ) : segment === 'statements' ? (
        statements?.totals ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <h4 className="m-section-title" style={{ marginBottom: 6 }}>Profit & Loss ({currency})</h4>
              <div className="m-kv-list">
                <div className="m-kv-row">
                  <span className="m-kv-label">Revenue</span>
                  <span className="m-kv-value mono">{formatMoney(statements.totals.revenue_minor || 0, currency)}</span>
                </div>
                <div className="m-kv-row">
                  <span className="m-kv-label">Gross profit</span>
                  <span className="m-kv-value mono">{formatMoney(statements.totals.gross_profit_minor || 0, currency)}</span>
                </div>
                <div className="m-kv-row">
                  <span className="m-kv-label">Operating expenses</span>
                  <span className="m-kv-value mono">{formatMoney(statements.totals.operating_expenses_minor || 0, currency)}</span>
                </div>
                <div className="m-kv-row">
                  <span className="m-kv-label">Net profit</span>
                  <span className="m-kv-value mono" style={{ fontWeight: 700 }}>
                    {formatMoney(statements.totals.net_profit_minor || 0, currency)}
                  </span>
                </div>
              </div>
            </div>
            <div>
              <h4 className="m-section-title" style={{ marginBottom: 6 }}>Balance Sheet ({currency})</h4>
              <div className="m-kv-list">
                <div className="m-kv-row">
                  <span className="m-kv-label">Total assets</span>
                  <span className="m-kv-value mono">{formatMoney(statements.totals.assets_minor || 0, currency)}</span>
                </div>
                <div className="m-kv-row">
                  <span className="m-kv-label">Total liabilities</span>
                  <span className="m-kv-value mono">{formatMoney(statements.totals.liabilities_minor || 0, currency)}</span>
                </div>
                <div className="m-kv-row">
                  <span className="m-kv-label">Total equity</span>
                  <span className="m-kv-value mono">{formatMoney(statements.totals.equity_minor || 0, currency)}</span>
                </div>
                <div className="m-kv-row">
                  <span className="m-kv-label">Equation check</span>
                  <StatusPill
                    status={statements.totals.balanced ? 'active' : 'failed'}
                    label={statements.totals.balanced ? 'Balanced' : 'Variance'}
                  />
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="m-empty">Post journal entries to generate P&L and Balance Sheet statements.</div>
        )
      ) : segment === 'aging' ? (
        aging ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {(
              [
                ['Receivables Aging (AR)', aging.receivables?.buckets || aging.receivables_buckets],
                ['Payables Aging (AP)', aging.payables?.buckets || aging.payables_buckets],
              ] as const
            ).map(([label, buckets]) => (
              <div key={label}>
                <h4 className="m-section-title" style={{ marginBottom: 6 }}>{label}</h4>
                <div className="m-kv-list">
                  {[
                    ['Current', buckets?.current || 0],
                    ['1–30 days', buckets?.['1_30'] || 0],
                    ['31–60 days', buckets?.['31_60'] || 0],
                    ['61–90 days', buckets?.['61_90'] || 0],
                    ['Over 90 days', buckets?.over_90 || 0],
                  ].map(([k, val]) => (
                    <div key={String(k)} className="m-kv-row">
                      <span className="m-kv-label">{k}</span>
                      <span className="m-kv-value mono">{formatMoney(Number(val), currency)}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="m-empty">Aging breakdown requires active Invoicing or Procurement.</div>
        )
      ) : segment === 'accounts' ? (
        <div className="m-flat-list">
          {accounts.map((acc) => {
            const d = unwrap(acc);
            return (
              <div key={acc.id} className="m-flat-row">
                <div className="m-row-main">
                  <div className="m-row-title">
                    <span className="mono" style={{ color: 'var(--fg-muted)', marginRight: 6 }}>
                      {d.code}
                    </span>
                    {d.name}
                  </div>
                  <div className="m-row-sub">
                    {String(d.account_type || d.type || 'account').replaceAll('_', ' ')}
                  </div>
                </div>
                <StatusPill status={acc.status || 'active'} />
              </div>
            );
          })}
          {accounts.length === 0 && <div className="m-empty">No chart of accounts configured yet.</div>}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {report ? (
            <>
              <div className="m-kv-list">
                <div className="m-kv-row">
                  <span className="m-kv-label">Books balanced</span>
                  <StatusPill status={report.balanced ? 'active' : 'failed'} label={report.balanced ? 'Balanced' : 'Out of balance'} />
                </div>
                {typeof report.net_profit_minor === 'number' && (
                  <div className="m-kv-row">
                    <span className="m-kv-label">Net profit ({currency})</span>
                    <span className="m-kv-value">{formatMoney(report.net_profit_minor, currency)}</span>
                  </div>
                )}
              </div>
              <div className="m-flat-list">
                {(report.trial_balance || []).map((row: any) => (
                  <div key={row.account_id || row.code} className="m-flat-row">
                    <div className="m-row-main">
                      <div className="m-row-title">
                        <span className="mono" style={{ color: 'var(--fg-muted)', marginRight: 6 }}>
                          {row.code}
                        </span>
                        {row.name}
                      </div>
                      <div className="m-row-sub">{row.account_type || row.type}</div>
                    </div>
                    <span className="m-row-amount">
                      {formatMoney(
                        row.net_debit_minor || -row.net_credit_minor || row.balance_minor || 0,
                        currency,
                      )}
                    </span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="m-empty">Complete accounting setup to view trial balance statements.</div>
          )}
        </div>
      )}

      <BottomSheet
        open={Boolean(selectedEntry)}
        title={selectedEntry?.reference || selectedEntry?.data?.reference || 'Journal Entry'}
        onClose={() => setSelectedEntry(null)}
      >
        {selectedEntry && (() => {
          const d = unwrap(selectedEntry);
          return (
            <>
              <div className="m-kv-list">
                <div className="m-kv-row">
                  <span className="m-kv-label">Date</span>
                  <span className="m-kv-value">{formatShortDate(d.entry_on || selectedEntry.created_at)}</span>
                </div>
                <div className="m-kv-row">
                  <span className="m-kv-label">Status</span>
                  <StatusPill status={selectedEntry.status || d.status} />
                </div>
                {d.description && (
                  <div className="m-kv-row">
                    <span className="m-kv-label">Memo</span>
                    <span className="m-kv-value">{d.description}</span>
                  </div>
                )}
              </div>
              {Array.isArray(d.lines) && d.lines.length > 0 && (
                <div className="m-flat-list">
                  {d.lines.map((line: any, i: number) => (
                    <div key={i} className="m-flat-row">
                      <div className="m-row-main">
                        <div className="m-row-title">
                          {line.account_code ? `${line.account_code} · ` : ''}
                          {line.account_name || line.account_id}
                        </div>
                        <div className="m-row-sub">{line.debit_minor > 0 ? 'Debit' : 'Credit'}</div>
                      </div>
                      <span className="m-row-amount">
                        {formatMoney(line.debit_minor || line.credit_minor || 0, d.currency || currency)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </>
          );
        })()}
      </BottomSheet>
    </>
  );
}

/* ============================================================================
 * 3. WORK (PROJECTS & TASKS) MOBILE WORKSPACE
 * ============================================================================ */
export function WorkMobileView({
  api,
  scope,
}: {
  api: OrgApi;
  scope: string;
}) {
  const [segment, setSegment] = useState<'projects' | 'tasks'>('projects');
  const [projects, setProjects] = useState<any[]>([]);
  const [tasks, setTasks] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedProject, setSelectedProject] = useState<any>(null);
  const [projectDetail, setProjectDetail] = useState<any>(null);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskPriority, setNewTaskPriority] = useState<'low' | 'normal' | 'high' | 'urgent'>('normal');
  const [creatingTask, setCreatingTask] = useState(false);
  const [taskNotice, setTaskNotice] = useState('');
  const [createProjectOpen, setCreateProjectOpen] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    Promise.allSettled([api('/work/projects'), api('/work/my-work?status=all')]).then(
      ([projRes, taskRes]) => {
        if (!alive) return;
        if (projRes.status === 'fulfilled') setProjects(projRes.value?.data || []);
        if (taskRes.status === 'fulfilled') setTasks(taskRes.value?.data || []);
        if (projRes.status === 'rejected' && taskRes.status === 'rejected') {
          setError(projRes.reason?.message || 'Unable to load Work.');
        }
        setLoading(false);
      },
    );
    return () => {
      alive = false;
    };
  }, [scope, revision]);

  async function submitProject(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.currentTarget));
    setCreatingTask(true);
    setError('');
    try {
      await api('/work/projects', 'POST', {
        name: String(fd.name || '').trim(),
        description: String(fd.description || '').trim(),
      });
      setCreateProjectOpen(false);
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCreatingTask(false);
    }
  }

  async function inspectProject(p: any) {
    setSelectedProject(p);
    setProjectDetail(null);
    setTaskNotice('');
    try {
      const detail = await api(`/work/projects/${p.id}`);
      setProjectDetail(detail);
    } catch {
      // keep summary
    }
  }

  async function addProjectTask(e: FormEvent) {
    e.preventDefault();
    if (!selectedProject || !newTaskTitle.trim()) return;
    setCreatingTask(true);
    setError('');
    setTaskNotice('');
    try {
      const stages = selectedProject?.data?.stages || projectDetail?.project?.data?.stages || [];
      const firstStage = stages[0]?.id || stages[0] || 'todo';
      await api(`/work/projects/${selectedProject.id}/tasks`, 'POST', {
        title: newTaskTitle.trim(),
        description: '',
        stage: String(firstStage),
        due_on: null,
        starts_on: null,
        priority: newTaskPriority,
      });
      setNewTaskTitle('');
      setTaskNotice('Task added.');
      const detail = await api(`/work/projects/${selectedProject.id}`);
      setProjectDetail(detail);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCreatingTask(false);
    }
  }

  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <div className="m-pill-row" style={{ margin: 0, padding: 0 }}>
          <button
            type="button"
            className={`m-action-pill${segment === 'projects' ? ' is-primary' : ''}`}
            onClick={() => setSegment('projects')}
          >
            Projects ({projects.length})
          </button>
          <button
            type="button"
            className={`m-action-pill${segment === 'tasks' ? ' is-primary' : ''}`}
            onClick={() => setSegment('tasks')}
          >
            My Tasks ({tasks.length})
          </button>
        </div>
        <button
          type="button"
          className="m-btn m-btn-primary m-btn-sm"
          onClick={() => setCreateProjectOpen(true)}
        >
          <Plus size={14} /> Project
        </button>
      </div>

      {error && <div className="m-alert is-error">{error}</div>}

      {loading ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="m-skeleton" />
          <div className="m-skeleton" />
        </div>
      ) : segment === 'projects' ? (
        projects.length === 0 ? (
          <div className="m-empty">
            <FolderKanban size={20} />
            <p className="m-empty-title">No projects yet</p>
            <span>Tap + Project above to create your first project workspace.</span>
          </div>
        ) : (
          <div className="m-flat-list">
            {projects.map((p) => {
              const d = p.data || p;
              const milestones = Array.isArray(d.milestones) ? d.milestones : [];
              const done = milestones.filter((m: any) => m.completed).length;
              return (
                <button
                  key={p.id}
                  type="button"
                  className="m-flat-row"
                  onClick={() => void inspectProject(p)}
                >
                  <div className="m-row-main">
                    <div className="m-row-title">{d.name || 'Untitled project'}</div>
                    <div className="m-row-sub">
                      {d.description || 'Project workspace'}
                      {milestones.length > 0 ? ` · ${done}/${milestones.length} milestones` : ''}
                    </div>
                  </div>
                  <ChevronRight size={15} color="var(--fg-muted)" />
                </button>
              );
            })}
          </div>
        )
      ) : tasks.length === 0 ? (
        <div className="m-empty">
          <p className="m-empty-title">No assigned tasks</p>
          <span>Tasks assigned to you across projects show up here.</span>
        </div>
      ) : (
        <div className="m-flat-list">
          {tasks.map((t) => {
            const d = t.data || t;
            return (
              <div key={t.id} className="m-flat-row">
                <div className="m-row-main">
                  <div className="m-row-title">{d.title || d.name || 'Task'}</div>
                  <div className="m-row-sub">
                    {t.project_name || d.stage || 'Task'}
                    {d.due_date ? ` · Due ${formatShortDate(d.due_date)}` : ''}
                  </div>
                </div>
                <StatusPill status={t.status || d.status || 'open'} />
              </div>
            );
          })}
        </div>
      )}

      <BottomSheet
        open={createProjectOpen}
        title="New Project"
        onClose={() => setCreateProjectOpen(false)}
      >
        <form onSubmit={submitProject} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label className="m-field">
            <span className="m-field-label">Project name</span>
            <input className="m-input" name="name" placeholder="e.g. Q2 Store Rollout" required />
          </label>
          <label className="m-field">
            <span className="m-field-label">Description</span>
            <textarea className="m-textarea" name="description" placeholder="Scope and key deliverables…" />
          </label>
          <button type="submit" className="m-btn m-btn-primary m-btn-block" disabled={creatingTask}>
            {creatingTask ? 'Creating…' : 'Create Project'}
          </button>
        </form>
      </BottomSheet>

      <BottomSheet
        open={Boolean(selectedProject)}
        title={selectedProject?.data?.name || 'Project'}
        onClose={() => setSelectedProject(null)}
      >
        {selectedProject && (
          <>
            {selectedProject.data?.description && (
              <p style={{ margin: 0, color: 'var(--fg-secondary)', fontSize: 13.5 }}>
                {selectedProject.data.description}
              </p>
            )}
            {taskNotice && <div className="m-alert is-success">{taskNotice}</div>}
            <form onSubmit={addProjectTask} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input
                className="m-input"
                style={{ flex: 1 }}
                value={newTaskTitle}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                placeholder="Add task to project…"
                required
              />
              <select
                className="m-select"
                style={{ width: 92 }}
                value={newTaskPriority}
                onChange={(e) => setNewTaskPriority(e.target.value as any)}
              >
                <option value="normal">Normal</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
                <option value="low">Low</option>
              </select>
              <button type="submit" className="m-btn m-btn-primary m-btn-sm" disabled={creatingTask}>
                <Plus size={14} />
              </button>
            </form>
            <h4 className="m-section-title">Tasks</h4>
            <div className="m-flat-list">
              {(projectDetail?.tasks || []).map((t: any) => (
                <div key={t.id} className="m-flat-row">
                  <div className="m-row-main">
                    <div className="m-row-title">{t.data?.title || t.title}</div>
                    <div className="m-row-sub">
                      {t.data?.priority || 'normal'}
                      {t.data?.due_date ? ` · Due ${formatShortDate(t.data.due_date)}` : ''}
                    </div>
                  </div>
                  <StatusPill status={t.status || t.data?.status} />
                </div>
              ))}
              {projectDetail && (projectDetail.tasks || []).length === 0 && (
                <div className="m-empty">No tasks in this project yet.</div>
              )}
            </div>
          </>
        )}
      </BottomSheet>
    </>
  );
}

/* ============================================================================
 * 4. PEOPLE (HR) MOBILE WORKSPACE
 * ============================================================================ */
export function PeopleMobileView({
  api,
  scope,
}: {
  api: OrgApi;
  scope: string;
}) {
  const [segment, setSegment] = useState<'employees' | 'attendance' | 'leave' | 'departments'>('employees');
  const [employees, setEmployees] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [leave, setLeave] = useState<any[]>([]);
  const [attendance, setAttendance] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<any>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    Promise.allSettled([
      api('/people/employees?offset=0'),
      api('/people/departments'),
      api('/people/leave'),
      api('/people/attendance'),
    ]).then(([eRes, dRes, lRes, aRes]) => {
      if (!alive) return;
      if (eRes.status === 'fulfilled') setEmployees(eRes.value?.data || []);
      if (dRes.status === 'fulfilled') setDepartments(dRes.value?.data || []);
      if (lRes.status === 'fulfilled') setLeave(lRes.value?.data || []);
      if (aRes.status === 'fulfilled') setAttendance(aRes.value?.data || []);
      if (eRes.status === 'rejected') setError(eRes.reason?.message || 'Unable to load People.');
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [scope, revision]);

  async function recordAttendanceAction(empId: string, action: 'check-in' | 'check-out') {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api(`/people/employees/${empId}/${action}`, 'POST', { confirm: true });
      setNotice(action === 'check-in' ? 'Checked in successfully.' : 'Checked out successfully.');
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const deptName = (id?: string) =>
    departments.find((d) => d.id === id)?.data?.name || 'General';

  return (
    <>
      <div className="m-pill-row">
        <button
          type="button"
          className={`m-action-pill${segment === 'employees' ? ' is-primary' : ''}`}
          onClick={() => setSegment('employees')}
        >
          Employees ({employees.length})
        </button>
        <button
          type="button"
          className={`m-action-pill${segment === 'attendance' ? ' is-primary' : ''}`}
          onClick={() => setSegment('attendance')}
        >
          Attendance ({attendance.length})
        </button>
        <button
          type="button"
          className={`m-action-pill${segment === 'leave' ? ' is-primary' : ''}`}
          onClick={() => setSegment('leave')}
        >
          Time Off ({leave.length})
        </button>
        <button
          type="button"
          className={`m-action-pill${segment === 'departments' ? ' is-primary' : ''}`}
          onClick={() => setSegment('departments')}
        >
          Departments ({departments.length})
        </button>
      </div>

      {notice && <div className="m-alert is-success">{notice}</div>}
      {error && <div className="m-alert is-error">{error}</div>}

      {loading ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="m-skeleton" />
          <div className="m-skeleton" />
        </div>
      ) : segment === 'employees' ? (
        employees.length === 0 ? (
          <div className="m-empty">
            <Users size={20} />
            <p className="m-empty-title">No employee profiles yet</p>
          </div>
        ) : (
          <div className="m-flat-list">
            {employees.map((emp) => {
              const d = emp.data || emp;
              return (
                <button
                  key={emp.id}
                  type="button"
                  className="m-flat-row"
                  onClick={() => setSelected(emp)}
                >
                  <div className="m-row-main">
                    <div className="m-row-title">{d.name || 'Employee'}</div>
                    <div className="m-row-sub">
                      {d.job_title || 'Team member'} · {deptName(d.department_id)}
                    </div>
                  </div>
                  <StatusPill status={emp.status || 'active'} />
                </button>
              );
            })}
          </div>
        )
      ) : segment === 'attendance' ? (
        <div className="m-flat-list">
          {attendance.length === 0 ? (
            <div className="m-empty">No attendance logs yet. Tap an employee to Check In / Out.</div>
          ) : (
            attendance.map((att) => {
              const d = att.data || att;
              const emp = employees.find((e) => e.id === d.employee_id);
              return (
                <div key={att.id} className="m-flat-row">
                  <div className="m-row-main">
                    <div className="m-row-title">{emp?.data?.name || d.employee_name || 'Employee'}</div>
                    <div className="m-row-sub">
                      In: {formatTimeRange(d.check_in)}
                      {d.check_out ? ` · Out: ${formatTimeRange(d.check_out)}` : ' · Active shift'}
                    </div>
                  </div>
                  <StatusPill status={att.status || (d.check_out ? 'completed' : 'open')} />
                </div>
              );
            })
          )}
        </div>
      ) : segment === 'leave' ? (
        <div className="m-flat-list">
          {leave.length === 0 ? (
            <div className="m-empty">No time-off requests recorded.</div>
          ) : (
            leave.map((lr) => {
              const d = lr.data || lr;
              return (
                <div key={lr.id} className="m-flat-row">
                  <div className="m-row-main">
                    <div className="m-row-title">{d.employee_name || d.leave_type || 'Leave request'}</div>
                    <div className="m-row-sub">
                      {formatShortDate(d.start_date)} – {formatShortDate(d.end_date)}
                    </div>
                  </div>
                  <StatusPill status={lr.status || d.status} />
                </div>
              );
            })
          )}
        </div>
      ) : (
        <div className="m-flat-list">
          {departments.length === 0 ? (
            <div className="m-empty">No departments configured yet.</div>
          ) : (
            departments.map((dept) => (
              <div key={dept.id} className="m-flat-row">
                <div className="m-row-main">
                  <div className="m-row-title">{dept.data?.name || 'Department'}</div>
                  <div className="m-row-sub">{dept.data?.description || 'Workspace department'}</div>
                </div>
                <StatusPill status={dept.status || 'active'} />
              </div>
            ))
          )}
        </div>
      )}

      <BottomSheet
        open={Boolean(selected)}
        title={selected?.data?.name || 'Employee'}
        onClose={() => setSelected(null)}
      >
        {selected && (
          <>
            <div className="m-kv-list">
              <div className="m-kv-row">
                <span className="m-kv-label">Role</span>
                <span className="m-kv-value">{selected.data?.job_title || '—'}</span>
              </div>
              <div className="m-kv-row">
                <span className="m-kv-label">Department</span>
                <span className="m-kv-value">{deptName(selected.data?.department_id)}</span>
              </div>
              {selected.data?.email && (
                <div className="m-kv-row">
                  <span className="m-kv-label">Email</span>
                  <span className="m-kv-value">{selected.data.email}</span>
                </div>
              )}
              {selected.data?.phone && (
                <div className="m-kv-row">
                  <span className="m-kv-label">Phone</span>
                  <span className="m-kv-value">{selected.data.phone}</span>
                </div>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="m-btn m-btn-primary"
                style={{ flex: 1 }}
                disabled={busy}
                onClick={() => void recordAttendanceAction(selected.id, 'check-in')}
              >
                <LogIn size={14} /> Check In
              </button>
              <button
                type="button"
                className="m-btn m-btn-secondary"
                style={{ flex: 1 }}
                disabled={busy}
                onClick={() => void recordAttendanceAction(selected.id, 'check-out')}
              >
                <LogOut size={14} /> Check Out
              </button>
            </div>
            {(selected.data?.phone || selected.data?.email) && (
              <div style={{ display: 'flex', gap: 8 }}>
                {selected.data?.phone && (
                  <a href={`tel:${selected.data.phone}`} className="m-btn m-btn-secondary" style={{ flex: 1 }}>
                    <Phone size={14} /> Call
                  </a>
                )}
                {selected.data?.email && (
                  <a href={`mailto:${selected.data.email}`} className="m-btn m-btn-secondary" style={{ flex: 1 }}>
                    <Mail size={14} /> Email
                  </a>
                )}
              </div>
            )}
          </>
        )}
      </BottomSheet>
    </>
  );
}

/* ============================================================================
 * 5. DOCUMENTS MOBILE WORKSPACE
 * ============================================================================ */
export function DocumentsMobileView({
  api,
  scope,
}: {
  api: OrgApi;
  scope: string;
}) {
  const [view, setView] = useState<'mine' | 'company' | 'shared' | 'starred' | 'recent'>('mine');
  const [folderStack, setFolderStack] = useState<{ id: string; name: string }[]>([]);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [docs, setDocs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [createFolderOpen, setCreateFolderOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [previewDoc, setPreviewDoc] = useState<{
    id: string;
    title: string;
    contentType: string;
    filename: string;
    base64: string;
    textPreview?: string;
  } | null>(null);
  const [loadingPreviewId, setLoadingPreviewId] = useState('');
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const currentFolder = folderStack[folderStack.length - 1] || null;
  const viewLabels: Record<typeof view, string> = {
    mine: 'My Files',
    company: 'Company',
    shared: 'Shared',
    starred: 'Starred',
    recent: 'Recent',
  };

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(query), 250);
    return () => window.clearTimeout(t);
  }, [query]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    const q = debouncedQuery.trim();
    const folderParam = q
      ? `&q=${encodeURIComponent(q)}`
      : currentFolder
        ? `&folder_id=${encodeURIComponent(currentFolder.id)}`
        : view === 'mine' || view === 'company'
          ? '&folder_id=root'
          : '';
    api(`/documents?view=${view}&offset=0${folderParam}`)
      .then((res) => {
        if (!alive) return;
        setDocs(res?.data || []);
        setLoading(false);
      })
      .catch((err) => {
        if (!alive) return;
        setError((err as Error).message || 'Documents could not be loaded.');
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [scope, view, currentFolder?.id, debouncedQuery, revision]);

  async function toggleStar(doc: any) {
    try {
      await api(`/documents/${doc.id}/star`, 'PUT', { starred: !doc.starred });
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function openFilePreview(doc: any, title: string) {
    setLoadingPreviewId(doc.id);
    setError('');
    try {
      const content = await api(`/documents/${doc.id}/content`);
      const contentType = String(content?.content_type || 'application/octet-stream');
      const base64 = String(content?.content_base64 || '');
      const filename = String(content?.filename || title || 'document');
      let textPreview: string | undefined;
      if (base64 && /^text\/|json|xml|csv|markdown/.test(contentType)) {
        try {
          textPreview = decodeURIComponent(escape(window.atob(base64))).slice(0, 8000);
        } catch {
          try {
            textPreview = window.atob(base64).slice(0, 8000);
          } catch {
            textPreview = undefined;
          }
        }
      }
      setPreviewDoc({ id: doc.id, title, contentType, filename, base64, textPreview });
    } catch (err) {
      setError((err as Error).message || 'Could not open file.');
    } finally {
      setLoadingPreviewId('');
    }
  }

  function downloadPreview() {
    if (!previewDoc?.base64) return;
    try {
      const bin = window.atob(previewDoc.base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: previewDoc.contentType || 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = previewDoc.filename || 'document';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch {
      setError('Could not download file on this device.');
    }
  }

  async function handleFileUpload(file: File | null) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError('Please choose a file smaller than 5 MB.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const raw = String(reader.result || '');
          const idx = raw.indexOf(',');
          resolve(idx >= 0 ? raw.slice(idx + 1) : raw);
        };
        reader.onerror = () => reject(new Error('Failed to read selected file.'));
        reader.readAsDataURL(file);
      });
      await api('/documents', 'POST', {
        kind: 'file',
        metadata: {
          name: file.name,
          description: 'Uploaded from AfriCore Mobile',
          tags: [],
        },
        policy: {
          visibility: view === 'company' ? 'company' : 'private',
          grants: [],
          folder_id: currentFolder?.id || null,
          inherit_folder: false,
          employee_id: null,
        },
        file: {
          filename: file.name,
          content_type: file.type || 'application/octet-stream',
          content_base64: base64,
        },
      });
      setNotice(`Uploaded ${file.name}.`);
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message || 'File upload failed.');
    } finally {
      setBusy(false);
    }
  }

  async function submitFolder(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.currentTarget));
    const folderName = String(fd.name || '').trim();
    if (!folderName) return;
    setBusy(true);
    setError('');
    try {
      await api('/documents', 'POST', {
        kind: 'folder',
        metadata: {
          name: folderName,
          description: '',
          tags: [],
        },
        policy: {
          visibility: view === 'company' ? 'company' : 'private',
          grants: [],
          folder_id: currentFolder?.id || null,
          inherit_folder: false,
          employee_id: null,
        },
      });
      setCreateFolderOpen(false);
      setRevision((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <input
        ref={uploadInputRef}
        type="file"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0] || null;
          e.target.value = '';
          void handleFileUpload(f);
        }}
      />

      <div className="m-search-row" style={{ marginBottom: 8 }}>
        <div className="m-search-box" style={{ flex: 1 }}>
          <Search size={15} color="var(--fg-muted)" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search files & folders…"
            aria-label="Search documents"
          />
        </div>
        <button
          type="button"
          className="m-btn m-btn-secondary m-btn-sm"
          disabled={busy}
          onClick={() => uploadInputRef.current?.click()}
        >
          <Upload size={14} /> Upload
        </button>
        <button
          type="button"
          className="m-btn m-btn-primary m-btn-sm"
          disabled={busy}
          onClick={() => setCreateFolderOpen(true)}
        >
          <Plus size={14} /> Folder
        </button>
      </div>

      <div className="m-pill-row" style={{ margin: '0 0 8px', padding: 0 }}>
        {(['mine', 'company', 'shared', 'starred', 'recent'] as const).map((v) => (
          <button
            key={v}
            type="button"
            className={`m-action-pill${view === v ? ' is-primary' : ''}`}
            onClick={() => {
              setView(v);
              setFolderStack([]);
            }}
          >
            {viewLabels[v]}
          </button>
        ))}
      </div>

      {folderStack.length > 0 && !debouncedQuery.trim() && (
        <div className="m-pill-row">
          <button
            type="button"
            className="m-action-pill"
            onClick={() => setFolderStack([])}
          >
            Root
          </button>
          {folderStack.map((f, idx) => (
            <button
              key={f.id}
              type="button"
              className={`m-action-pill${idx === folderStack.length - 1 ? ' is-active' : ''}`}
              onClick={() => setFolderStack((prev) => prev.slice(0, idx + 1))}
            >
              / {f.name}
            </button>
          ))}
        </div>
      )}

      {error && <div className="m-alert is-error">{error}</div>}
      {notice && <div className="m-alert is-success">{notice}</div>}

      {loading ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="m-skeleton" />
          <div className="m-skeleton" />
        </div>
      ) : docs.length === 0 ? (
        <div className="m-empty">
          <FileText size={20} />
          <p className="m-empty-title">
            {debouncedQuery.trim()
              ? `No files matching "${debouncedQuery.trim()}"`
              : `No files in ${currentFolder ? currentFolder.name : viewLabels[view].toLowerCase()}`}
          </p>
        </div>
      ) : (
        <div className="m-flat-list">
          {docs.map((doc) => {
            const d = doc.data || doc;
            const kind = doc.doc_kind || doc.kind || d.kind;
            const isFolder = kind === 'folder';
            const title = d.name || d.filename || d.file_name || doc.name || 'Document';
            const opening = loadingPreviewId === doc.id;
            return (
              <div key={doc.id} className="m-flat-row">
                <button
                  type="button"
                  disabled={opening}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    flex: 1,
                    minWidth: 0,
                    textAlign: 'left',
                  }}
                  onClick={() => {
                    if (isFolder) {
                      setFolderStack((prev) => [...prev, { id: doc.id, name: title }]);
                    } else {
                      void openFilePreview(doc, title);
                    }
                  }}
                >
                  <span className={`m-row-icon ${isFolder ? 'tone-amber' : 'tone-blue'}`}>
                    {isFolder ? <Folder size={16} /> : <FileText size={16} />}
                  </span>
                  <div className="m-row-main">
                    <div className="m-row-title">{title}</div>
                    <div className="m-row-sub">
                      {opening
                        ? 'Opening file…'
                        : isFolder
                          ? 'Folder · tap to open'
                          : `${formatFileSize(d.size_bytes || d.current_version?.size_bytes) || d.content_type || d.mime_type || 'File'} · tap to preview`}{' '}
                      · {formatShortDate(doc.updated_at || doc.created_at)}
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  className="m-icon-btn"
                  style={{ width: 38, height: 38, border: 0, background: 'transparent' }}
                  aria-label={doc.starred ? 'Unstar' : 'Star'}
                  onClick={() => void toggleStar(doc)}
                >
                  <Star
                    size={16}
                    fill={doc.starred ? 'var(--warning)' : 'none'}
                    color={doc.starred ? 'var(--warning)' : 'var(--fg-muted)'}
                  />
                </button>
              </div>
            );
          })}
        </div>
      )}

      <BottomSheet
        open={!!previewDoc}
        title={previewDoc?.title || 'Document preview'}
        onClose={() => setPreviewDoc(null)}
      >
        {previewDoc && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 12, color: 'var(--fg-secondary)' }}>
              {previewDoc.filename} · {previewDoc.contentType}
            </div>
            {previewDoc.contentType.startsWith('image/') && previewDoc.base64 ? (
              <img
                src={`data:${previewDoc.contentType};base64,${previewDoc.base64}`}
                alt={previewDoc.title}
                style={{ maxWidth: '100%', borderRadius: 8, border: '1px solid var(--border)' }}
              />
            ) : previewDoc.textPreview !== undefined ? (
              <pre
                style={{
                  margin: 0,
                  padding: 12,
                  borderRadius: 8,
                  background: 'var(--surface-2)',
                  border: '1px solid var(--border)',
                  fontSize: 12.5,
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  maxHeight: 320,
                  overflowY: 'auto',
                }}
              >
                {previewDoc.textPreview || '(Empty file)'}
              </pre>
            ) : (
              <div className="m-alert">
                Preview not available for this binary file type. Tap Download below to save it.
              </div>
            )}
            <button
              type="button"
              className="m-btn m-btn-primary m-btn-block"
              onClick={downloadPreview}
            >
              <Download size={15} /> Download {previewDoc.filename}
            </button>
          </div>
        )}
      </BottomSheet>

      <BottomSheet
        open={createFolderOpen}
        title={currentFolder ? `New folder in ${currentFolder.name}` : 'New Folder'}
        onClose={() => setCreateFolderOpen(false)}
      >
        <form onSubmit={submitFolder} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label className="m-field">
            <span className="m-field-label">Folder name</span>
            <input className="m-input" name="name" placeholder="e.g. Supplier Contracts" required />
          </label>
          <button type="submit" className="m-btn m-btn-primary m-btn-block" disabled={busy}>
            {busy ? 'Creating…' : 'Create Folder'}
          </button>
        </form>
      </BottomSheet>
    </>
  );
}
