import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Field, type API } from '../operations/UI';

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DatabaseManagerPanel({
  api,
  scope,
  isOwner,
  isManager,
  environment,
  onWorkspaceCloned,
}: {
  api: API;
  scope: string;
  isOwner: boolean;
  isManager: boolean;
  environment: string;
  onWorkspaceCloned?: () => void;
}) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api('/database/overview');
      setData(res);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [scope, load]);

  async function createSnapshot(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    setBusy(true);
    setError('');
    try {
      const snap = await api('/database/snapshots', 'POST', {
        label: String(fd.get('label') || 'Manual backup snapshot').trim(),
        notes: String(fd.get('notes') || '').trim(),
      });
      form.reset();
      setNotice(`Snapshot saved · SHA-256 ${String(snap.checksum_sha256 || '').slice(0, 12)}…`);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function exportBackup() {
    setBusy(true);
    setError('');
    try {
      const bundle = await api('/database/export');
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${data?.db_alias || 'africore-workspace'}-${environment}-backup.json`;
      a.click();
      URL.revokeObjectURL(url);
      setNotice(`Portable JSON backup downloaded (SHA-256 ${String(bundle.integrity_sha256 || '').slice(0, 12)}…).`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function cloneWorkspace(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    setBusy(true);
    setError('');
    try {
      const res = await api('/database/clone', 'POST', {
        name: String(fd.get('name') || '').trim(),
        include_apps: fd.get('include_apps') === 'on',
        include_products: fd.get('include_products') === 'on',
        include_customers: fd.get('include_customers') === 'on',
      });
      form.reset();
      setNotice(
        `Cloned workspace "${res.name}" (${res.db_alias}) with ${res.copied?.apps ?? 0} apps and ${res.copied?.products ?? 0} products.`,
      );
      onWorkspaceCloned?.();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function saveRouting(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const dsnRaw = String(fd.get('dedicated_dsn') || '').trim();
    setBusy(true);
    setError('');
    try {
      await api('/database/routing', 'PUT', {
        db_alias: String(fd.get('db_alias') || data?.db_alias || '').trim(),
        backup_retention_days: Math.max(7, Number(fd.get('backup_retention_days') || 30)),
        ...(dsnRaw ? { dedicated_dsn: dsnRaw } : {}),
      });
      setNotice('Workspace database routing preferences updated.');
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function resetSandbox(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    setBusy(true);
    setError('');
    try {
      const res = await api('/database/sandbox-reset', 'POST', {
        confirm_phrase: String(fd.get('confirm_phrase') || '').trim(),
        keep_catalog: fd.get('keep_catalog') === 'on',
      });
      form.reset();
      setNotice(
        `Sandbox reset complete (${res.deleted?.records ?? 0} records, ${res.deleted?.erp_objects ?? 0} ERP objects cleared; financial events & memberships preserved).`,
      );
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel" style={{ marginTop: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h2 style={{ margin: 0 }}>Workspace Database Manager</h2>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748b' }}>
            Odoo-inspired workspace database lifecycle on Neon PostgreSQL — transaction-scoped RLS isolation, checksummed snapshots, workspace cloning, and enterprise dedicated-DSN routing.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {isManager && (
            <button type="button" className="secondary-button" disabled={busy || loading} onClick={() => void exportBackup()}>
              Export JSON backup
            </button>
          )}
          <button type="button" className="secondary-button" disabled={busy || loading} onClick={() => void load()}>
            Refresh
          </button>
        </div>
      </div>

      {error && <p role="alert" className="alert error" style={{ marginTop: 10 }}>{error}</p>}
      {notice && <p role="status" className="alert" style={{ marginTop: 10 }}>{notice}</p>}

      {loading && !data ? (
        <p style={{ marginTop: 12 }}>Loading workspace database telemetry…</p>
      ) : data ? (
        <>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(155px, 1fr))',
              gap: 10,
              marginTop: 14,
            }}
          >
            <div className="metric-card">
              <span>Logical DB alias</span>
              <strong style={{ fontFamily: 'monospace', fontSize: 14 }}>{data.db_alias}</strong>
            </div>
            <div className="metric-card">
              <span>Isolation mode</span>
              <strong style={{ fontSize: 14 }}>
                {data.isolation_mode === 'dedicated_postgres'
                  ? 'Dedicated Neon DB'
                  : data.isolation_mode === 'shared_neon_rls'
                    ? 'Neon RLS Isolated'
                    : 'Local SQLite'}
              </strong>
            </div>
            <div className="metric-card">
              <span>Scoped rows</span>
              <strong>{Number(data.counts?.total_scoped_rows || 0).toLocaleString()}</strong>
            </div>
            <div className="metric-card">
              <span>Payload footprint</span>
              <strong>{formatBytes(Number(data.estimated_payload_bytes || 0))}</strong>
            </div>
            <div className="metric-card">
              <span>Installed apps / services</span>
              <strong>
                {data.counts?.installed_apps ?? 0} apps · {data.counts?.active_services ?? 0} services
              </strong>
            </div>
          </div>

          <p style={{ fontSize: 12.5, color: '#475569', marginTop: 10 }}>{data.isolation_summary}</p>

          {isManager && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
                gap: 16,
                marginTop: 16,
              }}
            >
              <form onSubmit={createSnapshot} className="panel" style={{ margin: 0 }}>
                <h3 style={{ marginTop: 0 }}>Create Backup Snapshot</h3>
                <Field label="Snapshot label">
                  <input name="label" required defaultValue={`Backup ${new Date().toISOString().slice(0, 10)}`} />
                </Field>
                <Field label="Notes (optional)">
                  <input name="notes" placeholder="Before month-end close" />
                </Field>
                <button type="submit" className="button" disabled={busy}>
                  Save SHA-256 snapshot
                </button>
              </form>

              <form onSubmit={cloneWorkspace} className="panel" style={{ margin: 0 }}>
                <h3 style={{ marginTop: 0 }}>Clone Workspace Database</h3>
                <Field label="New workspace name">
                  <input name="name" required placeholder="Branch / Staging Company" />
                </Field>
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6 }}>
                  <input type="checkbox" name="include_apps" defaultChecked /> Copy installed apps &amp; services
                </label>
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6 }}>
                  <input type="checkbox" name="include_products" defaultChecked /> Copy product catalog
                </label>
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10 }}>
                  <input type="checkbox" name="include_customers" /> Copy customer directory
                </label>
                <button type="submit" className="secondary-button" disabled={busy}>
                  Duplicate workspace
                </button>
              </form>

              {isOwner && (
                <form onSubmit={saveRouting} className="panel" style={{ margin: 0 }}>
                  <h3 style={{ marginTop: 0 }}>Database Identity &amp; Routing</h3>
                  <Field label="Logical database alias">
                    <input name="db_alias" required defaultValue={data.db_alias} />
                  </Field>
                  <Field label="Snapshot retention (days)">
                    <input
                      name="backup_retention_days"
                      type="number"
                      min={7}
                      max={365}
                      defaultValue={data.backup_retention_days || 30}
                    />
                  </Field>
                  {data.dedicated_dsn_allowed && (
                    <Field label="Enterprise Dedicated Neon DSN (optional)">
                      <input
                        name="dedicated_dsn"
                        type="password"
                        placeholder={data.dedicated_dsn_masked || 'postgresql://...?sslmode=verify-full'}
                      />
                    </Field>
                  )}
                  <button type="submit" className="secondary-button" disabled={busy}>
                    Save routing config
                  </button>
                </form>
              )}

              {isOwner && environment === 'sandbox' && (
                <form onSubmit={resetSandbox} className="panel" style={{ margin: 0 }}>
                  <h3 style={{ marginTop: 0 }}>Reset Sandbox Workspace</h3>
                  <p style={{ fontSize: 12.5, color: '#64748b', marginTop: 0 }}>
                    Clears disposable sandbox test records while keeping identities, memberships, audit log, and settled payment provenance intact.
                  </p>
                  <Field label="Type RESET SANDBOX to confirm">
                    <input name="confirm_phrase" required placeholder="RESET SANDBOX" />
                  </Field>
                  <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10 }}>
                    <input type="checkbox" name="keep_catalog" defaultChecked /> Keep customers directory
                  </label>
                  <button type="submit" className="secondary-button" disabled={busy}>
                    Reset sandbox data
                  </button>
                </form>
              )}
            </div>
          )}

          {Array.isArray(data.snapshots) && data.snapshots.length > 0 && (
            <div style={{ marginTop: 16 }}>
              <h3 style={{ marginBottom: 8 }}>Recent Database Snapshots</h3>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Label</th>
                      <th>Rows</th>
                      <th>Size</th>
                      <th>SHA-256 Checksum</th>
                      <th>Created</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.snapshots.map((s: any) => (
                      <tr key={s.id}>
                        <td>
                          <strong>{s.label}</strong>
                          {s.notes ? <div style={{ fontSize: 12, color: '#64748b' }}>{s.notes}</div> : null}
                        </td>
                        <td>{Number(s.total_rows || 0).toLocaleString()}</td>
                        <td>{formatBytes(Number(s.payload_bytes || 0))}</td>
                        <td style={{ fontFamily: 'monospace', fontSize: 12 }}>
                          {String(s.checksum_sha256 || '').slice(0, 16)}…
                        </td>
                        <td>{String(s.created_at || '').slice(0, 19).replace('T', ' ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      ) : null}
    </section>
  );
}
