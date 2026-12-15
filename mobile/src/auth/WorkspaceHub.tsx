import { useState, type FormEvent } from 'react';
import { Briefcase, Check, Code2, LogOut, Plus, User } from 'lucide-react';
import { api } from '../lib/api';
import { managedSignOut } from '../lib/auth';
import { navigateMobile } from '../lib/router';
import { SUPPORTED_CURRENCIES } from '../lib/format';
import { BottomSheet } from '../components/BottomSheet';

export function WorkspaceHub({
  account,
  onReloadAccount,
}: {
  account: any;
  onReloadAccount: () => void;
}) {
  const [creating, setCreating] = useState(false);
  const [kind, setKind] = useState<'business' | 'personal' | 'developer'>('business');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const workspaces: any[] = account?.workspaces || [];

  async function selectWorkspace(ws: any) {
    setBusy(true);
    setError('');
    try {
      await api('/api/auth/account/workspace', 'POST', { workspace_id: ws.id });
      const target =
        ws.kind === 'business' ? `/app/business/${ws.id}` : `/app/${ws.kind}`;
      navigateMobile(target);
      onReloadAccount();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function createWorkspace(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const fd = Object.fromEntries(new FormData(e.currentTarget));
    try {
      const payload =
        kind === 'business'
          ? {
              kind: 'business',
              name: String(fd.name || '').trim(),
              country: String(fd.country || 'KE'),
              currency: String(fd.currency || 'KES'),
            }
          : {
              kind,
              name: String(fd.name || '').trim(),
              currency: String(fd.currency || 'KES'),
            };
      const created = await api('/api/auth/account/workspaces', 'POST', payload);
      setCreating(false);
      onReloadAccount();
      const wsId = created?.workspace?.id || created?.id;
      if (wsId) {
        navigateMobile(kind === 'business' ? `/app/business/${wsId}` : `/app/${kind}`);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    await managedSignOut();
    navigateMobile('/login', true);
  }

  return (
    <main className="m-auth-page" style={{ justifyContent: 'flex-start' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div className="m-brand-mark">
          <span className="m-brand-badge">A</span>
          <span>Workspaces</span>
        </div>
        <button type="button" className="m-btn m-btn-secondary m-btn-sm" onClick={signOut}>
          <LogOut size={14} /> Sign out
        </button>
      </div>

      {error && <div className="m-alert is-error">{error}</div>}

      <div className="m-list">
        {workspaces.map((ws) => {
          const Icon =
            ws.kind === 'business' ? Briefcase : ws.kind === 'developer' ? Code2 : User;
          const active = account?.workspace?.id === ws.id;
          return (
            <button
              key={ws.id}
              type="button"
              className="m-list-row"
              disabled={busy}
              onClick={() => selectWorkspace(ws)}
            >
              <div className="m-quick-icon tone-green" style={{ flexShrink: 0 }}>
                <Icon size={18} />
              </div>
              <div className="m-row-main">
                <div className="m-row-title">{ws.name || ws.kind}</div>
                <div className="m-row-sub">
                  {ws.kind} · {ws.role || 'member'} · {ws.currency || 'KES'}
                </div>
              </div>
              {active && <Check size={18} color="var(--accent-fg)" />}
            </button>
          );
        })}
        {workspaces.length === 0 && (
          <div className="m-empty">
            <p className="m-empty-title">No workspaces yet</p>
            <span>Create your first business, personal, or developer workspace below.</span>
          </div>
        )}
      </div>

      <button
        type="button"
        className="m-btn m-btn-primary m-btn-block"
        onClick={() => setCreating(true)}
      >
        <Plus size={17} /> Create new workspace
      </button>

      <BottomSheet open={creating} title="New workspace" onClose={() => setCreating(false)}>
        <form id="new-ws-form" onSubmit={createWorkspace} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="m-segment-bar">
            {(['business', 'personal', 'developer'] as const).map((k) => (
              <button
                key={k}
                type="button"
                className={`m-segment-pill${kind === k ? ' is-active' : ''}`}
                onClick={() => setKind(k)}
              >
                {k[0].toUpperCase() + k.slice(1)}
              </button>
            ))}
          </div>
          <label className="m-field">
            <span className="m-field-label">Workspace name</span>
            <input
              className="m-input"
              name="name"
              placeholder={kind === 'business' ? 'e.g. Kilimani Traders Ltd' : 'My Workspace'}
              required
            />
          </label>
          <div className="m-form-row">
            <label className="m-field">
              <span className="m-field-label">Currency</span>
              <select className="m-select" name="currency" defaultValue="KES">
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            {kind === 'business' && (
              <label className="m-field">
                <span className="m-field-label">Country</span>
                <input className="m-input" name="country" defaultValue="KE" maxLength={2} />
              </label>
            )}
          </div>
          <button type="submit" className="m-btn m-btn-accent m-btn-block" disabled={busy}>
            {busy ? 'Creating…' : 'Create workspace'}
          </button>
        </form>
      </BottomSheet>
    </main>
  );
}
