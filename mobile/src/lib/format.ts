const ZERO_DECIMAL_CURRENCIES = new Set(['UGX', 'RWF', 'JPY', 'BIF']);

export function currencyFactor(currency = 'KES'): number {
  return ZERO_DECIMAL_CURRENCIES.has(currency.toUpperCase()) ? 1 : 100;
}

export function formatMoney(minor: number | null | undefined, currency = 'KES'): string {
  const value = typeof minor === 'number' && Number.isFinite(minor) ? minor : 0;
  const code = (currency || 'KES').toUpperCase();
  const divisor = currencyFactor(code);
  try {
    return new Intl.NumberFormat('en-KE', {
      style: 'currency',
      currency: code,
      maximumFractionDigits: divisor === 1 ? 0 : 2,
      minimumFractionDigits: divisor === 1 ? 0 : 2,
    }).format(value / divisor);
  } catch {
    return `${code} ${(value / divisor).toFixed(divisor === 1 ? 0 : 2)}`;
  }
}

export function parseMoneyInput(input: string, currency = 'KES'): number {
  const cleaned = String(input || '').replace(/[^0-9.-]/g, '').trim();
  if (!cleaned) return 0;
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * currencyFactor(currency));
}

export function todayISO(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Nairobi' });
}

export function plusDaysISO(days: number): string {
  const d = new Date(Date.now() + days * 86_400_000);
  return d.toLocaleDateString('en-CA', { timeZone: 'Africa/Nairobi' });
}

export function formatShortDate(value?: string | null): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return String(value);
  return parsed.toLocaleDateString('en-KE', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatRelativeTime(value?: string | null): string {
  if (!value) return '';
  const ts = Date.parse(value);
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.round((Date.now() - ts) / 1000);
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 86400 * 7) return `${Math.floor(diffSec / 86400)}d ago`;
  return formatShortDate(value);
}

export function statusTone(
  status?: string | null,
): 'success' | 'warning' | 'danger' | 'info' | 'agent' | 'neutral' {
  const s = String(status || '').toLowerCase();
  if (
    [
      'paid',
      'active',
      'approved',
      'completed',
      'confirmed',
      'delivered',
      'fulfilled',
      'won',
      'published',
      'verified',
      'succeeded',
      'posted',
      'open',
    ].includes(s)
  )
    return 'success';
  if (
    [
      'pending',
      'partially_paid',
      'pending_approval',
      'awaiting_approval',
      'in_progress',
      'review',
      'requires_review',
      'delayed',
      'scheduled',
      'low_stock',
      'sandbox',
      'sent',
    ].includes(s)
  )
    return 'warning';
  if (
    [
      'overdue',
      'failed',
      'rejected',
      'cancelled',
      'voided',
      'lost',
      'reversed',
      'expired',
      'disputed',
      'error',
      'blocked',
    ].includes(s)
  )
    return 'danger';
  if (['issued', 'draft', 'processing', 'dispatched', 'new', 'qualified'].includes(s))
    return 'info';
  if (['running', 'autonomous', 'agent'].includes(s)) return 'agent';
  return 'neutral';
}

export function humanize(value?: string | null): string {
  if (!value) return '—';
  return String(value).replaceAll('_', ' ').replaceAll('-', ' ');
}

export function initialsOf(name?: string | null): string {
  const parts = String(name || 'AC')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return 'AC';
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');
}

export function localIsoWithOffset(dateStr: string, timeStr = '09:00'): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0);
  if (Number.isNaN(dt.getTime())) return `${dateStr}T${timeStr}:00Z`;
  const offsetMin = -dt.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMin);
  const oh = String(Math.floor(abs / 60)).padStart(2, '0');
  const om = String(abs % 60).padStart(2, '0');
  return `${dateStr}T${timeStr}:00${sign}${oh}:${om}`;
}

export const SUPPORTED_CURRENCIES = ['KES', 'USD', 'EUR', 'GBP', 'UGX', 'TZS', 'RWF'];
