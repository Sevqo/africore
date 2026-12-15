import { useId, useState } from 'react';
import { formatMoney } from '../lib/format';

export type ChartPoint = {
  label: string;
  value: number;
};

/**
 * Fritsch–Carlson monotone cubic Hermite spline.
 * Never overshoots flat zeros or dips below the horizontal baseline.
 */
function buildMonotonePath(
  points: { x: number; y: number }[],
  minY: number,
  maxY: number,
): string {
  const n = points.length;
  if (n === 0) return '';
  if (n === 1) return `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  if (n === 2) {
    return `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)} L ${points[1].x.toFixed(2)} ${points[1].y.toFixed(2)}`;
  }

  const dx: number[] = [];
  const dy: number[] = [];
  const slopes: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const xDiff = Math.max(0.0001, points[i + 1].x - points[i].x);
    const yDiff = points[i + 1].y - points[i].y;
    dx.push(xDiff);
    dy.push(yDiff);
    slopes.push(yDiff / xDiff);
  }

  const m: number[] = new Array(n).fill(0);
  m[0] = slopes[0];
  m[n - 1] = slopes[n - 2];

  for (let i = 1; i < n - 1; i++) {
    const s0 = slopes[i - 1];
    const s1 = slopes[i];
    if (s0 * s1 <= 0) {
      m[i] = 0;
    } else {
      const w1 = 2 * dx[i] + dx[i - 1];
      const w2 = dx[i] + 2 * dx[i - 1];
      m[i] = (w1 + w2) / (w1 / s0 + w2 / s1);
    }
  }

  // Clamp tangents to prevent overshoot at flat segments
  for (let i = 0; i < n - 1; i++) {
    if (slopes[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
    } else {
      const alpha = m[i] / slopes[i];
      const beta = m[i + 1] / slopes[i];
      const dist = alpha * alpha + beta * beta;
      if (dist > 9) {
        const tau = 3 / Math.sqrt(dist);
        m[i] = tau * alpha * slopes[i];
        m[i + 1] = tau * beta * slopes[i];
      }
    }
  }

  const clampY = (val: number) => Math.max(minY, Math.min(maxY, val));
  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const p1 = points[i];
    const p2 = points[i + 1];
    const h = dx[i];
    const cp1x = p1.x + h / 3;
    const cp1y = clampY(p1.y + (m[i] * h) / 3);
    const cp2x = p2.x - h / 3;
    const cp2y = clampY(p2.y - (m[i + 1] * h) / 3);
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

  const linePath = buildMonotonePath(coords, padTop, H - padBottom);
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
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.16" />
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
              strokeWidth="1.8"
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
                      r={isActive ? 4 : 3}
                      fill="var(--accent)"
                      stroke="var(--bg-hero)"
                      strokeWidth="1.75"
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
