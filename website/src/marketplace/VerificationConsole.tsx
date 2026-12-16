import { useEffect, useState, type FormEvent } from 'react';
import { Field } from '../accounts/AccountUI';
import { VerificationReport } from '../trust/PassportWorkspace';

type Call = (suffix: string, method?: string, body?: unknown) => Promise<any>;

export function VerificationConsole({ call }: { call: Call }) {
  const [mode, setMode] = useState<'credential' | 'presentation' | 'proof'>('credential');
  const [credential, setCredential] = useState('');
  const [proofJson, setProofJson] = useState('');
  const [audience, setAudience] = useState('');
  const [nonce, setNonce] = useState('');
  const [report, setReport] = useState<any>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function loadHistory() {
    try {
      const res = await call('/verification/history');
      setHistory(res?.data || []);
    } catch {
      // ignore if service not active yet
    }
  }

  useEffect(() => {
    void loadHistory();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setReport(null);
    setBusy(true);
    try {
      const payload: Record<string, unknown> = {};
      if (mode === 'presentation') {
        payload.presentation = credential.trim();
        if (audience.trim()) payload.audience = audience.trim();
        if (nonce.trim()) payload.nonce = nonce.trim();
      } else if (mode === 'proof') {
        payload.credential = credential.trim();
        payload.proof = JSON.parse(proofJson);
      } else {
        payload.credential = credential.trim();
      }
      const res = await call('/verification', 'POST', payload);
      setReport(res);
      void loadHistory();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="service-marketplace">
      <p>
        Verify signed W3C Verifiable Credentials (ES256 JWT), Verifiable Presentations, or
        OpenZeppelin Merkle batch inclusion proofs through the metered Verification API.
      </p>
      {error && (
        <p className="alert error" role="alert">
          {error}
        </p>
      )}
      <form className="panel" onSubmit={submit}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
          <h2 style={{ margin: 0 }}>Verify Trust Artifact</h2>
          <div style={{ display: 'flex', gap: 6 }}>
            {(['credential', 'presentation', 'proof'] as const).map((m) => (
              <button
                key={m}
                type="button"
                className={mode === m ? 'button' : 'secondary-button'}
                onClick={() => setMode(m)}
              >
                {m === 'credential' ? 'VC JWT' : m === 'presentation' ? 'Presentation (VP)' : 'Merkle Proof'}
              </button>
            ))}
          </div>
        </div>
        <Field label={mode === 'presentation' ? 'Compact VP JWT' : 'Compact VC JWT'}>
          <textarea
            required
            minLength={20}
            maxLength={100000}
            rows={5}
            value={credential}
            onChange={(event) => setCredential(event.target.value)}
            placeholder="Paste a signed JWT artifact to verify."
          />
        </Field>
        {mode === 'presentation' && (
          <div className="form-grid">
            <Field label="Expected audience (optional)">
              <input value={audience} onChange={(e) => setAudience(e.target.value)} placeholder="Workspace ID or verifier URI" />
            </Field>
            <Field label="Challenge nonce (optional)">
              <input value={nonce} onChange={(e) => setNonce(e.target.value)} placeholder="Request nonce" />
            </Field>
          </div>
        )}
        {mode === 'proof' && (
          <Field label="Merkle Proof JSON">
            <textarea
              required
              rows={4}
              value={proofJson}
              onChange={(e) => setProofJson(e.target.value)}
              placeholder='{"root":"0x...","proof":["0x..."],"leaf":"0x..."}'
            />
          </Field>
        )}
        <button className="button" disabled={busy || credential.trim().length < 20}>
          {busy ? 'Verifying…' : `Verify ${mode}`}
        </button>
      </form>

      {report && (
        <section className="panel">
          <h2>Verification result ({report.check_kind || mode})</h2>
          <VerificationReport report={report} />
        </section>
      )}

      <section className="panel">
        <h2>Recent Verification Checks ({history.length})</h2>
        {history.length ? (
          history.slice(0, 15).map((item) => (
            <div className="list-row" key={item.id}>
              <div>
                <strong>{String(item.check_kind || 'credential').toUpperCase()}</strong>
                <span style={{ marginLeft: 8, fontSize: 12, color: '#64748b' }}>
                  {item.overall || 'checked'} · {item.created_at ? new Date(item.created_at).toLocaleString() : ''}
                </span>
              </div>
              <span className="badge">{item.valid ? 'Valid' : 'Review'}</span>
            </div>
          ))
        ) : (
          <p className="muted">No verification checks recorded yet.</p>
        )}
      </section>
    </div>
  );
}
