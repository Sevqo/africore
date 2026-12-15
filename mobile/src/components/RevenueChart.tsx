import { useId, useState } from 'react';
import { formatMoney } from '../lib/format';

export type ChartPoint = {
  label: string;
  value: number;
};

function buildSmoothPath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i === 0 ? i : i - 1];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2 < points.length ? i + 2 : i + 1];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return d;
}

export function RevenueChart({
  points,
  mode,
  currency,
}: {
  points: ChartPoint[];
  mode: 'line' | 'bar';
  currency: string;
}) {
  const gradId = useId();
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  const safePoints: ChartPoint[] =
    points.length >= 2
      ? points
      : points.length === 1
        ? [{ label: 'Prior', value: 0 }, points[0]]
        : [
            { label: 'W1', value: 0 },
            { label: 'W2', value: 0 },
            { label: 'W3', value: 0 },
            { label: 'Now', value: 0 },
          ];

  const W = 320;
  const H = 112;
  const padTop = 12;
  const padBottom = 10;
  const padX = 6;
  const plotW = W - padX * 2;
  const plotH = H - padTop - padBottom;
  const maxVal = Math.max(1, ...safePoints.map((p) => p.value));

  const coords = safePoints.map((p, idx) => {
    const x =
      safePoints.length === 1
        ? padX + plotW / 2
        : padX + (idx / (safePoints.length - 1)) * plotW;
    const y = padTop + plotH - (Math.max(0, p.value) / maxVal) * plotH;
    return { x, y, ...p };
  });

  const linePath = buildSmoothPath(coords);
  const areaPath =
    coords.length > 0
      ? `${linePath} L ${coords[coords.length - 1].x.toFixed(2)} ${(H - padBottom).toFixed(2)} L ${coords[0].x.toFixed(2)} ${(H - padBottom).toFixed(2)} Z`
      : '';

  const inspected = activeIdx !== null ? coords[activeIdx] : null;
  const firstLabel = safePoints[0]?.label || '';
  const midLabel =
    safePoints.length >= 3 ? safePoints[Math.floor(safePoints.length / 2)]?.label : '';
  const lastLabel = safePoints[safePoints.length - 1]?.label || '';

  return (
    <div className="m-chart-wrap">
      {inspected && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: 12,
            color: 'var(--fg-secondary)',
            marginBottom: 4,
          }}
        >
          <span>{inspected.label}</span>
          <strong className="tabular" style={{ color: 'var(--accent-fg)' }}>
            {formatMoney(inspected.value, currency)}
          </strong>
        </div>
      )}

      <svg
        className="m-chart-svg"
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label="Confirmed inflows chart"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.0" />
          </linearGradient>
        </defs>

        {/* Subtle Shopify horizontal dashed gridlines */}
        {[0, 0.5, 1].map((t) => {
          const y = padTop + plotH * t;
          return (
            <line
              key={t}
              x1={padX}
              y1={y}
              x2={W - padX}
              y2={y}
              stroke="var(--hairline)"
              strokeDasharray="3 4"
              strokeWidth="1"
            />
          );
        })}

        {mode === 'line' ? (
          <>
            <path d={areaPath} fill={`url(#${gradId})`} />
            <path
              d={linePath}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {coords.map((pt, idx) => {
              const isEnd = idx === coords.length - 1;
              const isActive = activeIdx === idx;
              return (
                <g key={idx}>
                  {(isEnd || isActive) && (
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={isActive ? 4.5 : 3.5}
                      fill="var(--accent)"
                      stroke="var(--bg-hero)"
                      strokeWidth="2"
                    />
                  )}
                  <rect
                    x={Math.max(0, pt.x - plotW / Math.max(4, coords.length * 2))}
                    y={0}
                    width={plotW / Math.max(2, coords.length)}
                    height={H}
                    fill="transparent"
                    style={{ cursor: 'pointer' }}
                    onClick={() => setActiveIdx((cur) => (cur === idx ? null : idx))}
                  />
                </g>
              );
            })}
          </>
        ) : (
          coords.map((pt, idx) => {
            const barW = Math.min(20, Math.max(6, (plotW / safePoints.length) * 0.52));
            const barH = Math.max(3, H - padBottom - pt.y);
            const x =
              padX +
              (idx + 0.5) * (plotW / safePoints.length) -
              barW / 2;
            const isHighlighted = activeIdx === idx || (activeIdx === null && idx === coords.length - 1);
            return (
              <rect
                key={idx}
                x={x}
                y={H - padBottom - barH}
                width={barW}
                height={barH}
                rx={4}
                fill={isHighlighted ? 'var(--accent)' : 'var(--bg-surface-hover)'}
                style={{ cursor: 'pointer' }}
                onClick={() => setActiveIdx((cur) => (cur === idx ? null : idx))}
              />
            );
          })
        )}
      </svg>

      <div className="m-chart-axis">
        <span>{firstLabel}</span>
        {midLabel && <span>{midLabel}</span>}
        <span>{lastLabel}</span>
      </div>
    </div>
  );
}
