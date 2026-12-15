import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Briefcase,
  Code2,
  Eye,
  EyeOff,
  Monitor,
  Play,
  ShieldCheck,
  User,
} from 'lucide-react';
import { managedClient, invalidateIdentity } from '../lib/auth';
import { api } from '../lib/api';
import { navigateMobile, switchToDesktop } from '../lib/router';
import { exitDemo, startDemo } from '../../../website/src/demo/transport';

type AuthMode = 'signin' | 'signup' | 'chooser' | 'recover' | 'verify' | 'reset';

export function AuthScreen({
  mode,
  kind,
}: {
  mode: AuthMode;
  kind?: 'business' | 'personal' | 'developer';
}) {
  const [selectedKind, setSelectedKind] = useState<'business' | 'personal' | 'developer'>(
    kind || 'business',
  );
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    exitDemo();
    const form = Object.fromEntries(new FormData(e.currentTarget));
    const email = String(form.email || '').trim();
    const password = String(form.password || '');
    const name = String(form.name || '').trim();
    const token = String(form.token || '').trim();

    if ((mode === 'signup' || mode === 'reset') && password.length < 8) {
      setError('Password must be at least 8 characters.');
      setBusy(false);
      return;
    }

    try {
      const client = await managedClient();
      if (client) {
        const callbackURL = `${window.location.origin}/mobile/auth/callback${
          mode === 'signup' ? `?create=${selectedKind}` : ''
        }`;
        const result =
          mode === 'signup'
            ? await client.signUp.email({
                name: name || email.split('@')[0],
                email,
                password,
                callbackURL,
              })
            : mode === 'signin'
              ? await client.signIn.email({ email, password })
              : mode === 'recover'
                ? await client.requestPasswordReset({
                    email,
                    redirectTo: `${window.location.origin}/mobile/reset`,
                  })
                : mode === 'reset'
                  ? await client.resetPassword({ newPassword: password, token })
                  : await client.emailOtp.verifyEmail({ email, otp: token });

        if (result?.error) {
          throw new Error(result.error.message || 'Authentication failed.');
        }

        if (mode === 'signin' || mode === 'verify') {
          invalidateIdentity();
          navigateMobile('/app', true);
          return;
        }
        if (mode === 'signup') {
          invalidateIdentity();
          setNotice('Account created. Check your inbox to verify, or sign in if already active.');
          navigateMobile(`/app?create=${selectedKind}`, true);
          return;
        }
        if (mode === 'recover') {
          setNotice('If an account matches that email, password reset instructions have been sent.');
          return;
        }
        if (mode === 'reset') {
          setNotice('Password updated. You can sign in now.');
          navigateMobile('/login', true);
          return;
        }
      } else {
        // Legacy local backend auth
        const endpoint =
          mode === 'signup'
            ? '/api/auth/signup'
            : mode === 'signin'
              ? '/api/auth/signin'
              : mode === 'recover'
                ? '/api/auth/recover'
                : mode === 'reset'
                  ? '/api/auth/reset'
                  : '/api/auth/verify';
        const payload =
          mode === 'signup'
            ? { name: name || email.split('@')[0], email, password, account_type: selectedKind }
            : mode === 'signin'
              ? { email, password }
              : mode === 'recover'
                ? { email }
                : mode === 'reset'
                  ? { token, password }
                  : { token };
        const res = await api(endpoint, 'POST', payload);
        if (mode === 'signin' || mode === 'signup') {
          invalidateIdentity();
          navigateMobile(mode === 'signup' ? `/app?create=${selectedKind}` : '/app', true);
          return;
        }
        setNotice(res?.message || 'Done. Continue to sign in.');
      }
    } catch (err) {
      setError((err as Error).message || 'Could not complete authentication.');
    } finally {
      setBusy(false);
    }
  }

  function launchDemo() {
    startDemo();
    navigateMobile('/app', true);
  }

  if (mode === 'chooser') {
    const options = [
      {
        kind: 'business' as const,
        title: 'Business Workspace',
        desc: 'Orders, POS, invoices, inventory, CRM, accounting, team & 26 connected apps.',
        icon: Briefcase,
      },
      {
        kind: 'personal' as const,
        title: 'Personal Workspace',
        desc: 'Track income, expenses, subscriptions, clients, invoices & AI assistant.',
        icon: User,
      },
      {
        kind: 'developer' as const,
        title: 'Developer Workspace',
        desc: 'API keys, webhooks, sandbox explorer, request logs, automations & Studio.',
        icon: Code2,
      },
    ];

    return (
      <main className="m-auth-page">
        <div className="m-brand-mark">
          <span className="m-brand-badge">A</span>
          <span>AfriCore Mobile</span>
        </div>

        <div>
          <h1 style={{ margin: '0 0 6px', fontSize: 26, letterSpacing: '-0.03em' }}>
            Choose your workspace
          </h1>
          <p style={{ margin: 0, color: 'var(--fg-secondary)', fontSize: 14.5 }}>
            Pick the account type you want to start with. You can add more workspaces anytime.
          </p>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {options.map((opt) => {
            const Icon = opt.icon;
            return (
              <button
                key={opt.kind}
                type="button"
                className="m-card"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 13,
                  textAlign: 'left',
                  width: '100%',
                }}
                onClick={() => navigateMobile(`/sign-up/${opt.kind}`)}
              >
                <div className="m-quick-icon tone-green" style={{ width: 42, height: 42, flexShrink: 0 }}>
                  <Icon size={20} />
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 700, fontSize: 15 }}>{opt.title}</div>
                  <div style={{ fontSize: 13, color: 'var(--fg-secondary)', marginTop: 2 }}>
                    {opt.desc}
                  </div>
                </div>
                <ArrowRight size={17} color="var(--fg-muted)" />
              </button>
            );
          })}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <button type="button" className="m-btn m-btn-secondary m-btn-block" onClick={launchDemo}>
            <Play size={16} /> Try Interactive Sandbox Demo
          </button>
          <button
            type="button"
            className="m-btn m-btn-block"
            style={{ color: 'var(--fg-secondary)' }}
            onClick={() => navigateMobile('/login')}
          >
            Already have an account? Sign in
          </button>
        </div>
      </main>
    );
  }

  const title =
    mode === 'signin'
      ? 'Sign in to AfriCore'
      : mode === 'signup'
        ? `Create ${selectedKind} account`
        : mode === 'recover'
          ? 'Reset your password'
          : mode === 'verify'
            ? 'Verify your email'
            : 'Choose a new password';

  return (
    <main className="m-auth-page">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div className="m-brand-mark">
          <span className="m-brand-badge">A</span>
          <span>AfriCore</span>
        </div>
        <span className="m-pill">Mobile App</span>
      </div>

      <div>
        <h1 style={{ margin: '0 0 6px', fontSize: 26, letterSpacing: '-0.03em' }}>{title}</h1>
        <p style={{ margin: 0, color: 'var(--fg-secondary)', fontSize: 14 }}>
          {mode === 'signin'
            ? 'Manage orders, invoices, POS, inventory, team, and your AI agent.'
            : mode === 'signup'
              ? 'Full sandbox evaluation included at KSh 0 with unlimited team members.'
              : 'Follow the steps below to keep your account protected.'}
        </p>
      </div>

      {mode === 'signup' && (
        <div className="m-segment-bar">
          {(['business', 'personal', 'developer'] as const).map((k) => (
            <button
              key={k}
              type="button"
              className={`m-segment-pill${selectedKind === k ? ' is-active' : ''}`}
              onClick={() => setSelectedKind(k)}
            >
              {k[0].toUpperCase() + k.slice(1)}
            </button>
          ))}
        </div>
      )}

      {error && (
        <div className="m-alert is-error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="m-alert is-success" role="status">
          {notice}
        </div>
      )}

      <form className="m-card" onSubmit={onSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {mode === 'signup' && (
          <label className="m-field">
            <span className="m-field-label">Full name</span>
            <input
              className="m-input"
              name="name"
              type="text"
              autoComplete="name"
              placeholder="e.g. Amina Ochieng"
              required
            />
          </label>
        )}

        {['signin', 'signup', 'recover', 'verify'].includes(mode) && (
          <label className="m-field">
            <span className="m-field-label">Email address</span>
            <input
              className="m-input"
              name="email"
              type="email"
              autoComplete="email"
              placeholder="you@business.co.ke"
              required
            />
          </label>
        )}

        {['verify', 'reset'].includes(mode) && (
          <label className="m-field">
            <span className="m-field-label">Verification / reset code</span>
            <input
              className="m-input mono"
              name="token"
              type="text"
              placeholder="Paste code from email"
              required
            />
          </label>
        )}

        {['signin', 'signup', 'reset'].includes(mode) && (
          <label className="m-field">
            <span className="m-field-label">Password</span>
            <div style={{ position: 'relative' }}>
              <input
                className="m-input"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                placeholder="At least 8 characters"
                style={{ paddingRight: 44 }}
                required
              />
              <button
                type="button"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword((v) => !v)}
                style={{
                  position: 'absolute',
                  right: 6,
                  top: 4,
                  width: 36,
                  height: 36,
                  display: 'grid',
                  placeItems: 'center',
                  color: 'var(--fg-muted)',
                }}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </label>
        )}

        <button type="submit" className="m-btn m-btn-primary m-btn-block" disabled={busy}>
          {busy
            ? 'Working…'
            : mode === 'signin'
              ? 'Sign in'
              : mode === 'signup'
                ? 'Create account'
                : mode === 'recover'
                  ? 'Send reset link'
                  : mode === 'verify'
                    ? 'Verify email'
                    : 'Save new password'}
          {!busy && <ArrowRight size={16} />}
        </button>

        {mode === 'signin' && (
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
            <button
              type="button"
              style={{ color: 'var(--fg-secondary)' }}
              onClick={() => navigateMobile('/forgot-password')}
            >
              Forgot password?
            </button>
            <button
              type="button"
              style={{ color: 'var(--accent-fg)', fontWeight: 600 }}
              onClick={() => navigateMobile('/get-started')}
            >
              Create account
            </button>
          </div>
        )}
      </form>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <button type="button" className="m-btn m-btn-secondary m-btn-block" onClick={launchDemo}>
          <Play size={16} /> Explore Interactive Demo (No Account Needed)
        </button>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '4px 2px',
            fontSize: 12.5,
            color: 'var(--fg-muted)',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <ShieldCheck size={14} /> Sandbox &amp; tenant isolated
          </span>
          <button
            type="button"
            onClick={() => switchToDesktop('/login')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              color: 'var(--fg-secondary)',
              fontWeight: 600,
            }}
          >
            <Monitor size={13} /> Desktop site
          </button>
        </div>
      </div>
    </main>
  );
}
