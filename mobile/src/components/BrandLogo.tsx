export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      width={size}
      height={size}
      aria-hidden="true"
      style={{ flexShrink: 0, display: 'block', borderRadius: Math.round(size * 0.24) }}
    >
      <rect width="64" height="64" rx="15" fill="#15342e" />
      <path d="M15 47 29 15h7l13 32h-8l-8-22-10 22z" fill="#c7f4a8" />
      <path
        d="m40 14 8 1-3 8"
        fill="none"
        stroke="#c7f4a8"
        strokeWidth="4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function BrandLogo({
  label = 'AfriCore',
  size = 32,
}: {
  label?: string;
  size?: number;
}) {
  return (
    <span className="m-brand-mark">
      <BrandMark size={size} />
      <span>
        {label}
        {label === 'AfriCore' && <span style={{ color: 'var(--accent-fg)' }}>.</span>}
      </span>
    </span>
  );
}
