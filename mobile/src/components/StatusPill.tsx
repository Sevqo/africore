import { humanize, statusTone } from '../lib/format';

export function StatusPill({
  status,
  label,
}: {
  status?: string | null;
  label?: string;
}) {
  const tone = statusTone(status);
  const dotClass = tone === 'neutral' ? '' : ` tone-${tone}`;
  return (
    <span className="m-status-inline">
      <span className={`m-status-dot${dotClass}`} aria-hidden="true" />
      {label || humanize(status)}
    </span>
  );
}
