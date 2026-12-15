import { humanize, statusTone } from '../lib/format';

export function StatusPill({
  status,
  label,
}: {
  status?: string | null;
  label?: string;
}) {
  const tone = statusTone(status);
  const toneClass = tone === 'neutral' ? '' : ` tone-${tone}`;
  return <span className={`m-pill${toneClass}`}>{label || humanize(status)}</span>;
}
