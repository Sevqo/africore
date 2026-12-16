import { useEffect, useRef, useState } from 'react';
import { Field, money, type API } from './UI';
import { DataTable } from '../components/DataTable';
import { parseSourceCSV } from './data-csv';
import { isDemo } from '../demo/transport';
export function DataPlatformView({ api, writable }: { api: API; writable: boolean }) {
  const [data, setData] = useState<any>(null),
    [rows, setRows] = useState<any[]>([]),
    [statementType, setStatementType] = useState<'standard' | 'auto' | 'individual_mpesa' | 'business_till' | 'business_paybill' | 'bank'>('auto'),
    [statementCurrency, setStatementCurrency] = useState('KES'),
    [detectedSource, setDetectedSource] = useState(''),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [revision, setRevision] = useState(0);
  const alive = useRef(true),
    keys = useRef(new Map<string, string>());
  useEffect(() => {
    alive.current = true;
    let live = true;
    if (!isDemo())
      api('/data/quality')
        .then((r) => {
          if (live) setData(r);
        })
        .catch((e) => {
          if (live) setError(e.message);
        });
    return () => {
      live = false;
      alive.current = false;
    };
  }, [revision]);
  if (isDemo())
    return (
      <section className="panel">
        <h2>Authorized source data</h2>
        <p>
          Sign in to import and inspect source lineage. Demo samples do not connect to external
          accounts.
        </p>
      </section>
    );
  return (
    <section className="panel finance-details">
      <h2>Data sources & quality</h2>
      <p>
        Import records you are authorized to process. Imported credits are recorded inflows, not
        automatically revenue or provider-confirmed payments.
      </p>
      {error && (
        <p role="alert" className="alert error">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {data?.sources.map((s: any) => (
        <article className="panel" key={s.source_id}>
          <h3>{s.source_id}</h3>
          <p>
            {s.records} normalized records · Last sync {new Date(s.last_sync).toLocaleString()} ·{' '}
            {s.stale ? 'Stale source; review freshness' : 'Recently imported'}
          </p>
          <p>Merchant imported · {s.latest_occurrence}</p>
        </article>
      ))}
      {data && !data.sources.length && <p>No authorized source import yet.</p>}
      {writable && (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
          <button
            className="secondary-button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError('');
              setNotice('');
              try {
                const res = await api('/data/route-expenses', 'POST', { limit: 100 });
                setNotice(
                  res.routed > 0
                    ? `Routed ${res.routed} imported outflow transaction${res.routed === 1 ? '' : 's'} into Expenses.`
                    : 'All imported outflow transactions are already routed to Expenses.',
                );
                setRevision((v) => v + 1);
              } catch (e: any) {
                setError(e?.message || 'Unable to route imported outflows.');
              } finally {
                setBusy(false);
              }
            }}
          >
            Route Imported Outflows → Expenses
          </button>
        </div>
      )}
      {writable && (
        <details open>
          <summary>Import M-Pesa, Bank Statement, or Standard CSV</summary>
          <p>
            Auto-detects M-Pesa Personal, M-Pesa Till/Paybill, Kenyan Bank CSVs, or standard
            (external_id,type,amount,currency,occurred_at) ledgers.
          </p>
          <div className="form-grid" style={{ marginBottom: 10 }}>
            <Field label="Statement format">
              <select
                value={statementType}
                onChange={(e) => setStatementType(e.target.value as any)}
                disabled={busy}
              >
                <option value="auto">Auto-detect (M-Pesa / Bank / Standard)</option>
                <option value="individual_mpesa">M-Pesa Personal Statement CSV</option>
                <option value="business_till">M-Pesa Buy Goods Till CSV</option>
                <option value="business_paybill">M-Pesa Paybill Statement CSV</option>
                <option value="bank">Bank Statement CSV (Debit/Credit)</option>
                <option value="standard">AfriCore Standard 5-Column CSV</option>
              </select>
            </Field>
            <Field label="Currency">
              <select
                value={statementCurrency}
                onChange={(e) => setStatementCurrency(e.target.value)}
                disabled={busy}
              >
                {['KES', 'USD', 'EUR', 'GBP', 'UGX', 'TZS', 'RWF'].map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Source CSV">
            <input
              type="file"
              accept=".csv,text/csv"
              disabled={busy}
              onChange={async (e) => {
                setError('');
                setNotice('');
                setRows([]);
                setDetectedSource('');
                const file = e.target.files?.[0];
                if (!file) return;
                const text = await file.text();
                try {
                  if (statementType === 'standard') {
                    setRows(parseSourceCSV(text));
                    setDetectedSource('standard_csv');
                  } else {
                    try {
                      const parsed = await api('/data/parse-statement', 'POST', {
                        source_type: statementType,
                        csv: text,
                        currency: statementCurrency,
                      });
                      setRows(parsed.rows || []);
                      setDetectedSource(parsed.detected_source_type || statementType);
                    } catch (parseErr) {
                      if (statementType === 'auto') {
                        setRows(parseSourceCSV(text));
                        setDetectedSource('standard_csv');
                      } else {
                        throw parseErr;
                      }
                    }
                  }
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
            />
          </Field>
          {detectedSource && rows.length > 0 && (
            <p className="muted">Detected format: <strong>{detectedSource}</strong></p>
          )}
          {rows.length > 0 && (
            <>
              <p>
                {rows.length} rows validated locally. Review the first five records before
                importing.
              </p>
              <DataTable>
                <thead>
                  <tr>
                    <th>Source ID</th>
                    <th>Direction</th>
                    <th>Amount</th>
                    <th>Occurred</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 5).map((r) => (
                    <tr key={r.external_id}>
                      <td>{r.external_id}</td>
                      <td>{r.type}</td>
                      <td>{money(r.amount_minor, r.currency)}</td>
                      <td>{r.occurred_at}</td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const form = e.currentTarget,
                    input = Object.fromEntries(new FormData(form)),
                    payload = {
                      source_id: input.source_id,
                      purpose: input.purpose,
                      authorized: input.authorized === 'on',
                      rows,
                    },
                    intent = JSON.stringify(payload);
                  if (!keys.current.has(intent)) keys.current.set(intent, crypto.randomUUID());
                  setBusy(true);
                  setError('');
                  try {
                    const r = await api('/data/imports', 'POST', payload, {
                      'Idempotency-Key': keys.current.get(intent)!,
                    });
                    if (!alive.current) return;
                    setNotice(
                      r.imported +
                        ' records imported; ' +
                        r.duplicates +
                        ' unchanged duplicates skipped.',
                    );
                    setRows([]);
                    setRevision((v) => v + 1);
                  } catch (e) {
                    if (alive.current) setError((e as Error).message);
                  } finally {
                    if (alive.current) setBusy(false);
                  }
                }}
              >
                <Field label="Stable source name">
                  <input
                    name="source_id"
                    pattern="[a-zA-Z0-9_-]+"
                    minLength={3}
                    maxLength={100}
                    required
                    placeholder="authorized-ledger"
                  />
                </Field>
                <Field label="Permitted processing purpose">
                  <textarea name="purpose" required minLength={10} maxLength={500} />
                </Field>
                <label className="checkbox-field">
                  <input type="checkbox" name="authorized" required />I am authorized to process
                  these records for the stated purpose.
                </label>
                <button className="button" disabled={busy}>
                  {busy ? 'Importing…' : 'Import reviewed records'}
                </button>
              </form>
            </>
          )}
        </details>
      )}
      {data && (
        <>
          <h3>Source mappings</h3>
          <DataTable>
            <thead>
              <tr>
                <th>Source</th>
                <th>Source record</th>
                <th>Canonical record</th>
                <th>Transformation</th>
              </tr>
            </thead>
            <tbody>
              {data.data.map((r: any) => (
                <tr key={r.id}>
                  <td>{r.source_id}</td>
                  <td>{r.source_record_id}</td>
                  <td>{r.record_id}</td>
                  <td>{r.transformation_version}</td>
                </tr>
              ))}
            </tbody>
          </DataTable>
          <p>
            {data.limit} most recent mappings. {data.limitations}
          </p>
        </>
      )}
    </section>
  );
}
