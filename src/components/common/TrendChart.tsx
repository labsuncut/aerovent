import { memo, useMemo } from 'react';
import { fmt, fmtClock } from '../../utilities/format';

export interface ChartSeries {
  key: string;
  label: string;
  color: string;
  dash?: string;
  values: readonly (number | null)[];
  step?: boolean;
}

interface Props {
  title: string;
  times: readonly number[];
  series: ChartSeries[];
  /** Shaded target band in y units. */
  band?: { lo: number; hi: number; label?: string };
  /** Horizontal threshold lines. */
  lines?: { y: number; label: string; tone: 'warning' | 'critical' | 'target' }[];
  yMin?: number;
  yMax?: number;
  height?: number;
  decimals?: number;
}

const W = 560;
const PAD = { l: 44, r: 10, t: 8, b: 20 };
const MAX_POINTS = 280;

/** Lightweight SVG trend. Null samples (invalid/stale readings) leave a visible gap, never a fake line. */
export const TrendChart = memo(function TrendChart({ title, times, series, band, lines = [], yMin, yMax, height = 150, decimals = 0 }: Props) {
  const H = height;
  const model = useMemo(() => {
    const n = times.length;
    const stride = Math.max(1, Math.ceil(n / MAX_POINTS));
    const idx: number[] = [];
    for (let i = 0; i < n; i += stride) idx.push(i);
    if (n > 0 && idx[idx.length - 1] !== n - 1) idx.push(n - 1);

    let lo = yMin ?? Number.POSITIVE_INFINITY;
    let hi = yMax ?? Number.NEGATIVE_INFINITY;
    if (yMin === undefined || yMax === undefined) {
      for (const s of series) {
        for (const i of idx) {
          const v = s.values[i];
          if (v === null || v === undefined || !Number.isFinite(v)) continue;
          if (yMin === undefined && v < lo) lo = v;
          if (yMax === undefined && v > hi) hi = v;
        }
      }
      for (const extra of [band?.lo, band?.hi, ...lines.map((l) => l.y)]) {
        if (extra === undefined) continue;
        if (yMin === undefined && extra < lo) lo = extra;
        if (yMax === undefined && extra > hi) hi = extra;
      }
    }
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
      lo = 0;
      hi = 1;
    }
    if (hi - lo < 1e-9) hi = lo + 1;
    const margin = (hi - lo) * 0.08;
    if (yMin === undefined) lo -= margin;
    if (yMax === undefined) hi += margin;

    const t0 = times[0] ?? 0;
    const t1 = times[n - 1] ?? 1;
    const span = Math.max(1e-6, t1 - t0);
    const x = (t: number): number => PAD.l + ((t - t0) / span) * (W - PAD.l - PAD.r);
    const y = (v: number): number => PAD.t + (1 - (v - lo) / (hi - lo)) * (H - PAD.t - PAD.b);

    const paths = series.map((s) => {
      let d = '';
      let pen = false;
      let prevY = 0;
      for (const i of idx) {
        const v = s.values[i];
        if (v === null || v === undefined || !Number.isFinite(v)) {
          pen = false;
          continue;
        }
        const px = x(times[i]!);
        const py = y(Math.min(hi, Math.max(lo, v)));
        if (!pen) d += `M${px.toFixed(1)} ${py.toFixed(1)}`;
        else if (s.step) d += `H${px.toFixed(1)}V${py.toFixed(1)}`;
        else d += `L${px.toFixed(1)} ${py.toFixed(1)}`;
        pen = true;
        prevY = py;
      }
      void prevY;
      return d;
    });
    const ticks = [0, 0.5, 1].map((f) => lo + (hi - lo) * f);
    return { paths, x, y, lo, hi, t0, t1, ticks };
  }, [times, series, band, lines, yMin, yMax, H]);

  const last = (s: ChartSeries): number | null => {
    for (let i = s.values.length - 1; i >= 0 && i >= s.values.length - 3; i -= 1) {
      const v = s.values[i];
      if (v !== null && v !== undefined) return v;
    }
    return null;
  };

  return (
    <figure className="chart">
      <figcaption>
        <span className="chart-title">{title}</span>
        <span className="chart-legend">
          {series.map((s) => (
            <span key={s.key} className="legend-item">
              <svg width="18" height="6" aria-hidden="true">
                <line x1="0" y1="3" x2="18" y2="3" stroke={s.color} strokeWidth="2" strokeDasharray={s.dash} />
              </svg>
              {s.label}
              <bdi dir="ltr" className="num legend-val">
                {fmt(last(s), decimals)}
              </bdi>
            </span>
          ))}
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title} className="chart-svg">
        {band && (
          <rect x={PAD.l} y={model.y(Math.min(model.hi, band.hi))} width={W - PAD.l - PAD.r} height={Math.max(0, model.y(Math.max(model.lo, band.lo)) - model.y(Math.min(model.hi, band.hi)))} className="chart-band" />
        )}
        {model.ticks.map((tick) => (
          <g key={tick}>
            <line x1={PAD.l} x2={W - PAD.r} y1={model.y(tick)} y2={model.y(tick)} className="chart-grid" />
            <text x={PAD.l - 6} y={model.y(tick) + 3} textAnchor="end" className="chart-tick">
              {fmt(tick, decimals)}
            </text>
          </g>
        ))}
        {lines.map((line) =>
          line.y >= model.lo && line.y <= model.hi ? (
            <g key={line.label}>
              <line x1={PAD.l} x2={W - PAD.r} y1={model.y(line.y)} y2={model.y(line.y)} className={`chart-line chart-line-${line.tone}`} />
              <text x={W - PAD.r - 2} y={model.y(line.y) - 3} textAnchor="end" className={`chart-line-label chart-line-label-${line.tone}`}>
                {line.label}
              </text>
            </g>
          ) : null,
        )}
        {model.paths.map((d, i) => (
          <path key={series[i]!.key} d={d} fill="none" stroke={series[i]!.color} strokeWidth="1.6" strokeDasharray={series[i]!.dash} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        ))}
        <text x={PAD.l} y={H - 5} className="chart-tick">
          {fmtClock(model.t0)}
        </text>
        <text x={W - PAD.r} y={H - 5} textAnchor="end" className="chart-tick">
          {fmtClock(model.t1)}
        </text>
      </svg>
    </figure>
  );
});
