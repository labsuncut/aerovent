import { memo, useId, useState, type ReactNode } from 'react';
import { PARAM_META_BY_KEY } from '../../configuration/defaults';
import { useT } from '../../localization/i18n';
import { STATUS_NAMES } from '../../localization/strings';
import { actions, useApp } from '../../state/store';
import type { Provenance, SimConfig, Status } from '../../types';
import { fmt } from '../../utilities/format';

/** Status glyph: each status has its own SHAPE, so meaning never depends on colour alone. */
export const StatusGlyph = memo(function StatusGlyph({ status, size = 12 }: { status: Status; size?: number }) {
  const common = { width: size, height: size, viewBox: '0 0 12 12', 'aria-hidden': true, className: `glyph glyph-${status}` } as const;
  switch (status) {
    case 'normal':
      return (
        <svg {...common}>
          <circle cx="6" cy="6" r="4" fill="currentColor" />
        </svg>
      );
    case 'warning':
      return (
        <svg {...common}>
          <path d="M6 1.2 11.3 10.6H.7Z" fill="currentColor" />
        </svg>
      );
    case 'critical':
      return (
        <svg {...common}>
          <path d="M6 .6 11.4 6 6 11.4.6 6Z" fill="currentColor" />
          <path d="M6 3.2v3.4M6 8.2v.9" stroke="var(--bg-0)" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );
    case 'offline':
      return (
        <svg {...common}>
          <circle cx="6" cy="6" r="4.2" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M3 9 9 3" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      );
    case 'unverified':
      return (
        <svg {...common}>
          <circle cx="6" cy="6" r="4.4" fill="none" stroke="currentColor" strokeWidth="1.3" strokeDasharray="2 1.6" />
          <path d="M4.6 4.7c0-1 .7-1.5 1.5-1.5s1.4.5 1.4 1.3c0 1.1-1.4 1.1-1.4 2.2M6.1 8.4v.4" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
        </svg>
      );
  }
});

export function StatusBadge({ status, label }: { status: Status; label?: string }) {
  const { tp } = useT();
  return (
    <span className={`badge badge-${status}`}>
      <StatusGlyph status={status} />
      <span>{label ?? tp(STATUS_NAMES[status])}</span>
    </span>
  );
}

export function Panel({ title, actions: panelActions, children, className = '', note }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; note?: ReactNode }) {
  return (
    <section className={`panel ${className}`}>
      {(title || panelActions) && (
        <header className="panel-head">
          <h2>{title}</h2>
          {panelActions && <div className="panel-actions">{panelActions}</div>}
        </header>
      )}
      <div className="panel-body">{children}</div>
      {note && <footer className="panel-note">{note}</footer>}
    </section>
  );
}

/** Numbers and units are always rendered left-to-right, even inside Arabic text. */
export function Num({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <bdi dir="ltr" className={`num ${className}`}>
      {children}
    </bdi>
  );
}

export type Trend = 'up' | 'down' | 'flat' | null;

export function TrendArrow({ trend }: { trend: Trend }) {
  if (!trend) return null;
  const label = trend === 'up' ? 'rising' : trend === 'down' ? 'falling' : 'steady';
  const d = trend === 'up' ? 'M2 8 6 3l4 5' : trend === 'down' ? 'M2 4l4 5 4-5' : 'M2 6h8';
  return (
    <svg className="trend-arrow" width="12" height="12" viewBox="0 0 12 12" role="img" aria-label={label}>
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Trend from the oldest to newest of a short window, with a dead-band. */
export function trendOf(values: readonly (number | null)[], deadband: number): Trend {
  const valid = values.filter((v): v is number => v !== null);
  if (valid.length < 3) return null;
  const delta = valid[valid.length - 1]! - valid[0]!;
  if (Math.abs(delta) <= deadband) return 'flat';
  return delta > 0 ? 'up' : 'down';
}

export interface ReadoutProps {
  label: string;
  value: number | null;
  decimals?: number;
  unit: string;
  status: Status;
  /** Secondary line, e.g. target or range. */
  sub?: ReactNode;
  trend?: Trend;
  tag?: string;
  /** Marker position 0..1 on the range bar; null hides the marker. */
  bar?: { pos: number | null; lo?: number; hi?: number };
  testId?: string;
}

export const Readout = memo(function Readout({ label, value, decimals = 0, unit, status, sub, trend = null, tag, bar, testId }: ReadoutProps) {
  const { t, tp } = useT();
  const trusted = value !== null && Number.isFinite(value);
  return (
    <div className={`readout readout-${status}`} data-testid={testId} data-status={status}>
      <div className="readout-top">
        <span className="readout-label">{label}</span>
        {tag && <span className="tag">{tag}</span>}
      </div>
      <div className="readout-value">
        <Num className="readout-number">{trusted ? fmt(value, decimals) : '—'}</Num>
        <Num className="readout-unit">{unit}</Num>
        <TrendArrow trend={trusted ? trend : null} />
      </div>
      {bar && (
        <div className="rangebar" aria-hidden="true">
          {bar.lo !== undefined && bar.hi !== undefined && <span className="rangebar-band" style={{ insetInlineStart: `${bar.lo * 100}%`, width: `${(bar.hi - bar.lo) * 100}%` }} />}
          {bar.pos !== null && trusted && <span className="rangebar-mark" style={{ insetInlineStart: `${Math.min(1, Math.max(0, bar.pos)) * 100}%` }} />}
        </div>
      )}
      <div className="readout-foot">
        <span className={`status-text status-${status}`}>
          <StatusGlyph status={status} size={10} />
          {trusted || status === 'offline' || status === 'unverified' ? tp(STATUS_NAMES[status]) : t('noValue')}
        </span>
        {sub && <span className="readout-sub">{sub}</span>}
      </div>
    </div>
  );
});

export function ProvenanceTag({ provenance }: { provenance: Provenance }) {
  const { t } = useT();
  return <span className={`prov prov-${provenance}`}>{t(`prov.${provenance}`)}</span>;
}

/** Validated numeric input bound to one configuration parameter. */
export function ParamField({ paramKey, compact = false }: { paramKey: keyof SimConfig; compact?: boolean }) {
  const meta = PARAM_META_BY_KEY[paramKey]!;
  const value = useApp((s) => s.cfg[paramKey]);
  const { tr } = useT();
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const commit = (text: string): void => {
    const parsed = Number(text);
    const problem = text.trim() === '' ? 'Enter a number' : actions.setConfig(paramKey, parsed);
    setError(problem);
    if (!problem) setDraft(null);
  };
  return (
    <div className={`field ${error ? 'field-error' : ''} ${compact ? 'field-compact' : ''}`}>
      <label htmlFor={id}>
        <span>{tr(meta.label)}</span>
        <ProvenanceTag provenance={meta.provenance} />
      </label>
      <div className="field-row">
        <input
          id={id}
          type="number"
          inputMode="decimal"
          dir="ltr"
          min={meta.min}
          max={meta.max}
          step={meta.step}
          value={draft ?? String(value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={`${id}-help`}
          onChange={(e) => {
            setDraft(e.target.value);
            commit(e.target.value);
          }}
          onBlur={() => {
            setDraft(null);
            setError(null);
          }}
        />
        <Num className="field-unit">{meta.unit}</Num>
      </div>
      <p id={`${id}-help`} className="field-help">
        {error ? <span role="alert">{error}</span> : compact ? null : meta.note}
      </p>
    </div>
  );
}

export function Toggle({ label, checked, onChange, tone, testId }: { label: string; checked: boolean; onChange: (checked: boolean) => void; tone?: 'danger'; testId?: string }) {
  return (
    <label className={`toggle ${tone === 'danger' ? 'toggle-danger' : ''}`}>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} data-testid={testId} />
      <span className="toggle-track" aria-hidden="true" />
      <span>{label}</span>
    </label>
  );
}

export function Slider({ label, value, min, max, step, unit, onChange, decimals = 0, testId }: { label: string; value: number; min: number; max: number; step: number; unit: string; onChange: (v: number) => void; decimals?: number; testId?: string }) {
  const id = useId();
  return (
    <div className="slider">
      <label htmlFor={id}>
        <span>{label}</span>
        <Num>
          {fmt(value, decimals)} {unit}
        </Num>
      </label>
      <input id={id} type="range" dir="ltr" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} data-testid={testId} />
    </div>
  );
}
