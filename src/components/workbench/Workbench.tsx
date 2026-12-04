import { useId, useState, type ReactNode } from 'react';
import { PARAM_META } from '../../configuration/defaults';
import {
  ASSUMPTIONS,
  DISCREPANCIES,
  EQUIPMENT_SPECS,
  FISHBONE,
  FISHBONE_BY_ID,
  FISHBONE_EFFECT,
  IMPROVEMENTS,
  KIND_LABEL,
  MISSING,
  PHASES,
  RISKS,
  SCHEDULE_VARIANTS,
  TRACEABILITY,
  type RegisterKind,
  type RegisterRow,
} from '../../configuration/registers';
import { actualAch, hoodAirflow, hoodOpeningArea, requiredGeneralAirflow } from '../../engineering/airflow';
import { affinityPowerKw, lifeCycleCost, savingsPercent, simplePaybackYears } from '../../engineering/energy';
import { useT } from '../../localization/i18n';
import { STATE_NAMES } from '../../localization/strings';
import { useApp } from '../../state/store';
import type { OperatingState } from '../../types';
import { fmt, fmtMoney } from '../../utilities/format';
import { Num, Panel, ProvenanceTag } from '../common/ui';

type TabId = 'calc' | 'architecture' | 'logic' | 'fishbone' | 'risks' | 'equipment' | 'trace' | 'registers' | 'project';

const TABS: { id: TabId; label: readonly [string, string] }[] = [
  { id: 'calc', label: ['Calculators', 'الحاسبات'] },
  { id: 'architecture', label: ['System architecture', 'بنية النظام'] },
  { id: 'logic', label: ['Control logic', 'منطق التحكم'] },
  { id: 'fishbone', label: ['Fishbone', 'عظمة السمكة'] },
  { id: 'risks', label: ['Risk register', 'سجل المخاطر'] },
  { id: 'equipment', label: ['Equipment & parameters', 'المعدات والمعايير'] },
  { id: 'trace', label: ['Traceability', 'التتبع'] },
  { id: 'registers', label: ['Assumptions & gaps', 'الافتراضات والنواقص'] },
  { id: 'project', label: ['Project schedule', 'جدول المشروع'] },
];

/* ------------------------------------------------------------------ */
/* Calculators                                                         */
/* ------------------------------------------------------------------ */

interface FieldSpec {
  key: string;
  label: string;
  unit: string;
  initial: number;
  min?: number;
  max?: number;
  /** Zero allowed (default: must be > 0). */
  allowZero?: boolean;
}

/** Text → validated number. Returns the error message when the input is not usable. */
function parseField(spec: FieldSpec, text: string): { value: number; error: string | null } {
  const value = Number(text);
  if (text.trim() === '' || !Number.isFinite(value)) return { value: Number.NaN, error: 'Enter a number' };
  if (value < 0) return { value, error: 'Must not be negative' };
  if (value === 0 && !spec.allowZero) return { value, error: 'Must be greater than zero' };
  if (spec.min !== undefined && value < spec.min) return { value, error: `Minimum ${spec.min} ${spec.unit}` };
  if (spec.max !== undefined && value > spec.max) return { value, error: `Maximum ${spec.max} ${spec.unit}` };
  return { value, error: null };
}

function useFields(specs: FieldSpec[]): { values: Record<string, number>; valid: boolean; inputs: ReactNode } {
  const [texts, setTexts] = useState<Record<string, string>>(() => Object.fromEntries(specs.map((s) => [s.key, String(s.initial)])));
  const baseId = useId();
  const parsed = specs.map((spec) => ({ spec, ...parseField(spec, texts[spec.key] ?? '') }));
  const values = Object.fromEntries(parsed.map((p) => [p.spec.key, p.value]));
  const valid = parsed.every((p) => p.error === null);
  const inputs = (
    <div className="param-grid">
      {parsed.map(({ spec, error }) => {
        const id = `${baseId}-${spec.key}`;
        return (
          <div key={spec.key} className={`field ${error ? 'field-error' : ''}`}>
            <label htmlFor={id}>
              <span>{spec.label}</span>
            </label>
            <div className="field-row">
              <input
                id={id}
                type="number"
                inputMode="decimal"
                dir="ltr"
                step="any"
                value={texts[spec.key] ?? ''}
                aria-invalid={error ? true : undefined}
                aria-describedby={`${id}-err`}
                onChange={(e) => setTexts((prev) => ({ ...prev, [spec.key]: e.target.value }))}
                data-testid={`calc-${spec.key}`}
              />
              <Num className="field-unit">{spec.unit}</Num>
            </div>
            <p id={`${id}-err`} className="field-help">
              {error && <span role="alert">{error}</span>}
            </p>
          </div>
        );
      })}
    </div>
  );
  return { values, valid, inputs };
}

function Result({ label, value, unit, testId }: { label: string; value: string; unit: string; testId?: string }) {
  return (
    <div className="result">
      <span>{label}</span>
      <span>
        <Num>
          <span data-testid={testId}>{value}</span>
        </Num>{' '}
        <span className="result-unit">{unit}</span>
      </span>
    </div>
  );
}

const INVALID = '—';

function AirflowCalc() {
  const f = useFields([
    { key: 'vol', label: 'Room volume V', unit: 'm³', initial: 100 },
    { key: 'ach', label: 'Air changes ACH', unit: '1/h', initial: 12 },
  ]);
  const q = f.valid ? requiredGeneralAirflow(f.values.vol!, f.values.ach!) : null;
  return (
    <Panel title="General airflow from air changes">
      {f.inputs}
      <p className="formula">Q [m³/h] = V [m³] × ACH [1/h]</p>
      <Result label="Required general airflow" value={q === null ? INVALID : fmt(q, 0)} unit="m³/h" testId="calc-airflow-result" />
      <Result label="Same flow" value={q === null ? INVALID : fmt(q / 3.6, 0)} unit="L/s" />
    </Panel>
  );
}

function AchCalc() {
  const f = useFields([
    { key: 'q', label: 'General airflow Q', unit: 'm³/h', initial: 1200, allowZero: true },
    { key: 'achVol', label: 'Room volume V', unit: 'm³', initial: 100 },
  ]);
  const ach = f.valid ? actualAch(f.values.q!, f.values.achVol!) : null;
  return (
    <Panel title="Air changes from airflow" note="Count general room airflow only. Do not add hood airflow unless it is designed to ventilate the room as well.">
      {f.inputs}
      <p className="formula">ACH [1/h] = Q [m³/h] ÷ V [m³]</p>
      <Result label="Actual air changes" value={ach === null ? INVALID : fmt(ach, 2)} unit="ACH" testId="calc-ach-result" />
      <Result label="Time for one air change" value={ach === null || ach <= 0 ? INVALID : fmt(60 / ach, 1)} unit="min" />
    </Panel>
  );
}

function HoodCalc() {
  const f = useFields([
    { key: 'width', label: 'Opening width', unit: 'm', initial: 0.8, min: 0.6, max: 1.0 },
    { key: 'depth', label: 'Opening depth', unit: 'm', initial: 0.15 },
    { key: 'vel', label: 'Face velocity', unit: 'm/s', initial: 2.0 },
  ]);
  const area = f.valid ? hoodOpeningArea(f.values.width!, f.values.depth!) : null;
  const q = area === null ? null : hoodAirflow(f.values.vel!, area);
  return (
    <Panel
      title="Hood airflow from face velocity"
      note="Width is limited to the source range 0.6–1.0 m. Depth is an assumption: the source gives no second dimension. Face velocity at the opening is not capture velocity at the dust source."
    >
      {f.inputs}
      <p className="formula">{'A [m²] = width × depth\nQ [m³/h] = v [m/s] × A [m²] × 3600'}</p>
      <Result label="Opening area" value={area === null ? INVALID : fmt(area, 3)} unit="m²" />
      <Result label="Hood airflow" value={q === null ? INVALID : fmt(q, 0)} unit="m³/h" testId="calc-hood-result" />
    </Panel>
  );
}

function EnergyCalc() {
  const f = useFields([
    { key: 'rated', label: 'Rated fan power', unit: 'kW', initial: 2.2 },
    { key: 'sSmart', label: 'Variable-speed average', unit: '%', initial: 55, max: 100, allowZero: true },
    { key: 'sBase', label: 'Constant baseline speed', unit: '%', initial: 75, max: 100 },
    { key: 'hours', label: 'Operating time', unit: 'h', initial: 8760 },
    { key: 'tariff', label: 'Tariff', unit: 'JOD/kWh', initial: 0.12, allowZero: true },
  ]);
  const smartKw = f.valid ? affinityPowerKw(f.values.rated!, f.values.sSmart! / 100) : null;
  const baseKw = f.valid ? affinityPowerKw(f.values.rated!, f.values.sBase! / 100) : null;
  const smartKwh = smartKw === null ? null : smartKw * f.values.hours!;
  const baseKwh = baseKw === null ? null : baseKw * f.values.hours!;
  const pct = smartKwh === null || baseKwh === null ? null : savingsPercent(baseKwh, smartKwh);
  return (
    <Panel
      title="Fan energy from the affinity law"
      note="A single average speed understates energy when speed varies, because power follows the cube of speed. The simulator integrates power step by step instead."
    >
      {f.inputs}
      <p className="formula">{'P [kW] = P_rated × (speed ÷ 100)³\nE [kWh] = P [kW] × t [h]\nsaving [%] = (E_base − E_var) ÷ E_base × 100'}</p>
      <Result label="Variable-speed power" value={smartKw === null ? INVALID : fmt(smartKw, 3)} unit="kW" />
      <Result label="Baseline power" value={baseKw === null ? INVALID : fmt(baseKw, 3)} unit="kW" />
      <Result label="Variable-speed energy" value={smartKwh === null ? INVALID : fmtMoney(smartKwh, 0)} unit="kWh" />
      <Result label="Baseline energy" value={baseKwh === null ? INVALID : fmtMoney(baseKwh, 0)} unit="kWh" />
      <Result label="Energy difference" value={pct === null ? INVALID : fmt(pct, 1)} unit="%" testId="calc-energy-result" />
      <Result label="Cost difference" value={smartKwh === null || baseKwh === null ? INVALID : fmtMoney((baseKwh - smartKwh) * f.values.tariff!, 0)} unit="JOD" />
    </Panel>
  );
}

function LccCalc() {
  const f = useFields([
    { key: 'capA', label: 'Capital — baseline', unit: 'JOD', initial: 4000, allowZero: true },
    { key: 'enA', label: 'Annual energy — baseline', unit: 'JOD/yr', initial: 975, allowZero: true },
    { key: 'mtA', label: 'Annual maintenance — baseline', unit: 'JOD/yr', initial: 400, allowZero: true },
    { key: 'capB', label: 'Capital — smart', unit: 'JOD', initial: 5500, allowZero: true },
    { key: 'enB', label: 'Annual energy — smart', unit: 'JOD/yr', initial: 385, allowZero: true },
    { key: 'mtB', label: 'Annual maintenance — smart', unit: 'JOD/yr', initial: 450, allowZero: true },
    { key: 'years', label: 'Period', unit: 'yr', initial: 10 },
  ]);
  const v = f.values;
  const a = f.valid ? lifeCycleCost(v.capA!, v.enA!, v.mtA!, v.years!) : null;
  const b = f.valid ? lifeCycleCost(v.capB!, v.enB!, v.mtB!, v.years!) : null;
  const net = f.valid ? v.enA! + v.mtA! - (v.enB! + v.mtB!) : null;
  const payback = net === null ? null : simplePaybackYears(v.capB! - v.capA!, net);
  return (
    <Panel title="Life-cycle cost and simple payback" note="Undiscounted. All default figures are placeholders, not quotations.">
      {f.inputs}
      <p className="formula">{'LCC [JOD] = capital + years × (annual energy + annual maintenance)\npayback [yr] = extra capital ÷ net annual saving   (none if net saving ≤ 0)'}</p>
      <Result label="Life-cycle cost — baseline" value={a === null ? INVALID : fmtMoney(a, 0)} unit="JOD" />
      <Result label="Life-cycle cost — smart" value={b === null ? INVALID : fmtMoney(b, 0)} unit="JOD" />
      <Result label="Net annual saving" value={net === null ? INVALID : fmtMoney(net, 0)} unit="JOD/yr" />
      <Result label="Simple payback" value={!f.valid ? INVALID : payback === null ? 'none' : fmt(payback, 1)} unit={payback === null ? '' : 'yr'} testId="calc-payback-result" />
    </Panel>
  );
}

function Calculators() {
  return (
    <div className="grid-2">
      <AirflowCalc />
      <AchCalc />
      <HoodCalc />
      <EnergyCalc />
      <LccCalc />
      <p className="callout" style={{ alignSelf: 'start' }}>
        These calculators are independent of the running simulation. They use the same tested functions as the simulation engine. Invalid input gives no result instead of a guessed one.
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Diagrams                                                            */
/* ------------------------------------------------------------------ */

const ArrowDefs = () => (
  <defs>
    <marker id="dg-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0 0 8 4 0 8Z" fill="var(--text-3)" />
    </marker>
  </defs>
);

function DgBox({ x, y, w, h, title, lines = [], cls = '' }: { x: number; y: number; w: number; h: number; title: string; lines?: string[]; cls?: string }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={3} className={`dg-box ${cls}`} />
      <text x={x + w / 2} y={y + 15} textAnchor="middle" className="dg-title">
        {title}
      </text>
      {lines.map((line, i) => (
        <text key={line} x={x + w / 2} y={y + 29 + i * 12} textAnchor="middle">
          {line}
        </text>
      ))}
    </g>
  );
}

const Arrow = ({ d, accent }: { d: string; accent?: boolean }) => <path d={d} className={`dg-line ${accent ? 'dg-line-accent' : ''}`} markerEnd="url(#dg-arrow)" />;

function Architecture() {
  return (
    <Panel title="Signal and decision flow" note="Software layers of this simulator. A real installation would put the safety functions in separate, validated hardware.">
      <svg viewBox="0 0 900 330" className="diagram" role="img" aria-label="Architecture: plant model feeds sensors, sensors feed validation, validation feeds the controller, the controller commands the drive and the alarm manager; history feeds analytics and the display.">
        <ArrowDefs />
        <DgBox x={20} y={20} w={170} h={70} title="Scenario & inputs" lines={['Occupancy, crusher request,', 'disturbances, injected faults']} />
        <DgBox x={20} y={130} w={170} h={84} title="Plant model" lines={['Fan + duct + filters', 'Room pressure, dust, VOC,', 'temperature (well-mixed)']} cls="dg-box-accent" />
        <DgBox x={240} y={130} w={150} h={84} title="Sensor layer" lines={['Seeded noise', 'Frozen / no-signal faults', 'Time stamp per sample']} />
        <DgBox x={440} y={130} w={150} h={84} title="Signal validation" lines={['Good / stale / bad', 'Invalid → unknown,', 'never a normal value']} />
        <DgBox x={640} y={20} w={240} h={70} title="Alarm manager" lines={['Delay, latch, acknowledge, reset', 'One record per cause; bounded log']} />
        <DgBox x={640} y={130} w={240} h={84} title="Supervisory controller" lines={['11-state machine, proving, purge', 'Safety constraints before energy', 'Reason recorded for each decision']} cls="dg-box-accent" />
        <DgBox x={240} y={250} w={150} h={60} title="VFD command" lines={['Speed setpoint, ramp limit']} />
        <DgBox x={440} y={250} w={150} h={60} title="History" lines={['Telemetry, transitions, energy']} />
        <DgBox x={640} y={250} w={240} h={60} title="Display, analytics, CSV export" lines={['Dashboard, twin, energy, maintenance']} />
        <Arrow d="M105 90V128" />
        <Arrow d="M190 172H238" />
        <Arrow d="M390 172H438" />
        <Arrow d="M590 172H638" />
        <Arrow d="M760 130V92" />
        <Arrow d="M640 200C560 232 440 236 392 262" accent />
        <Arrow d="M240 280C170 280 120 260 108 216" accent />
        <Arrow d="M760 214V248" />
        <Arrow d="M590 280H638" />
        <Arrow d="M515 214V248" />
      </svg>
    </Panel>
  );
}

const COL = [20, 185, 350, 515, 680, 845] as const;
const ROW = [40, 130, 230] as const;
const STATE_POS: Record<OperatingState, [number, number]> = {
  INIT: [COL[0], ROW[0]],
  STANDBY: [COL[1], ROW[0]],
  OCCUPIED: [COL[2], ROW[0]],
  PRESTART: [COL[3], ROW[0]],
  ACTIVE: [COL[4], ROW[0]],
  ELEVATED: [COL[5], ROW[0]],
  PURGE: [COL[4], ROW[1]],
  MAINT_REQUIRED: [COL[2], ROW[1]],
  FAULT: [COL[1], ROW[2]],
  EMERGENCY: [COL[0], ROW[2]],
  RECOVERY: [COL[2], ROW[2]],
};

const STATE_NOTES: Record<OperatingState, string> = {
  INIT: 'Self-test. Fan ramps to the standby setpoint; sensors must report valid data before leaving.',
  STANDBY: 'Unoccupied. Reduced general ventilation, never below the modeled floor. Hood closed.',
  OCCUPIED: 'People detected (or occupancy unknown). Full general ventilation at the target ACH.',
  PRESTART: 'Crusher requested. Hood opens, fan ramps. Airflow, hood velocity, pressure and fan must be proven.',
  ACTIVE: 'Extraction proven. Simulated start permission granted; crusher runs.',
  ELEVATED: 'Dust, VOC or temperature above a demo threshold. General ventilation boosted.',
  PURGE: 'Crusher stopped. Hood keeps extracting for the purge time.',
  MAINT_REQUIRED: 'A filter reached the notification threshold. Ventilation continues; new crusher starts are held.',
  FAULT: 'A critical condition. Permission removed, fan commanded to maximum available ventilation, start inhibited.',
  EMERGENCY: 'Emergency input. Alarm and start inhibit concept only — no real shutdown sequence is modeled.',
  RECOVERY: 'After reset. Conditions must stay healthy for the recovery time before normal operation.',
};

const W = 140;
const H = 44;

function StateDiagram() {
  const { tp, reason } = useT();
  const control = useApp((s) => s.sim.control);
  const L = (id: OperatingState): number => STATE_POS[id][0];
  const R = (id: OperatingState): number => STATE_POS[id][0] + W;
  const CX = (id: OperatingState): number => STATE_POS[id][0] + W / 2;
  const T = (id: OperatingState): number => STATE_POS[id][1];
  const B = (id: OperatingState): number => STATE_POS[id][1] + H;
  const CY = (id: OperatingState): number => STATE_POS[id][1] + H / 2;
  const critical: OperatingState[] = ['FAULT', 'EMERGENCY'];
  return (
    <>
      <Panel
        title="Operating state machine"
        actions={
          <span className="tag" data-testid="logic-current">
            {tp(STATE_NAMES[control.mode])}
          </span>
        }
        note={reason(control.reason)}
      >
        <svg viewBox="0 0 1005 290" className="diagram" role="img" aria-label={`State machine with eleven operating states. Current state: ${STATE_NAMES[control.mode][0]}.`}>
          <ArrowDefs />
          <Arrow d={`M${R('INIT')} ${CY('INIT')}H${L('STANDBY') - 2}`} />
          <Arrow d={`M${R('STANDBY')} ${T('STANDBY') + 14}H${L('OCCUPIED') - 2}`} />
          <Arrow d={`M${L('OCCUPIED')} ${T('OCCUPIED') + 32}H${R('STANDBY') + 2}`} />
          <Arrow d={`M${R('OCCUPIED')} ${CY('OCCUPIED')}H${L('PRESTART') - 2}`} />
          <Arrow d={`M${R('PRESTART')} ${CY('PRESTART')}H${L('ACTIVE') - 2}`} />
          <Arrow d={`M${R('ACTIVE')} ${T('ACTIVE') + 14}H${L('ELEVATED') - 2}`} />
          <Arrow d={`M${L('ELEVATED')} ${T('ELEVATED') + 32}H${R('ACTIVE') + 2}`} />
          <Arrow d={`M${CX('ACTIVE')} ${B('ACTIVE')}V${T('PURGE') - 2}`} />
          <Arrow d={`M${CX('ELEVATED')} ${B('ELEVATED')}V${CY('PURGE')}H${R('PURGE') + 2}`} />
          <Arrow d={`M${L('PURGE')} ${CY('PURGE')}H${CX('PRESTART')}V${B('OCCUPIED') + 14}H${CX('OCCUPIED') + 45}V${B('OCCUPIED') + 2}`} />
          <Arrow d={`M${CX('OCCUPIED') - 30} ${B('OCCUPIED')}V${T('MAINT_REQUIRED') - 2}`} />
          <Arrow d={`M${CX('OCCUPIED') - 5} ${T('MAINT_REQUIRED')}V${B('OCCUPIED') + 2}`} />
          <Arrow d={`M${R('FAULT')} ${CY('FAULT')}H${L('RECOVERY') - 2}`} accent />
          <Arrow d={`M${CX('EMERGENCY')} ${T('EMERGENCY')}V208H${CX('RECOVERY')}V${T('RECOVERY') - 2}`} accent />
          <Arrow d={`M${R('RECOVERY')} ${CY('RECOVERY')}H${R('RECOVERY') + 24}V194H${CX('STANDBY')}V${B('STANDBY') + 2}`} accent />
          <text x={560} y={244}>From any state: critical alarm → Fault, emergency input → Emergency.</text>
          <text x={560} y={258}>Reset is accepted only when the cause is gone and the alarm is acknowledged.</text>
          <text x={560} y={272}>Recovery returns to Standby after its checks hold.</text>
          {(Object.keys(STATE_POS) as OperatingState[]).map((id) => {
            const [x, y] = STATE_POS[id];
            const current = control.mode === id;
            return (
              <g key={id} data-state={id} data-current={current}>
                <rect x={x} y={y} width={W} height={H} rx={3} className={`dg-box ${current ? 'dg-box-current' : critical.includes(id) ? 'dg-box-critical' : ''}`} />
                <text x={x + W / 2} y={y + 19} textAnchor="middle" className="dg-title">
                  {id === 'ELEVATED' ? 'Elevated demand' : STATE_NAMES[id][0]}
                </text>
                <text x={x + W / 2} y={y + 33} textAnchor="middle">
                  {current ? '● current' : id}
                </text>
              </g>
            );
          })}
        </svg>
      </Panel>
      <Panel title="What each state does">
        <div className="table-wrap">
          <table>
            <tbody>
              {(Object.keys(STATE_NOTES) as OperatingState[]).map((id) => (
                <tr key={id}>
                  <th scope="row">{tp(STATE_NAMES[id])}</th>
                  <td dir="ltr">{STATE_NOTES[id]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <Panel title="Rules the controller always applies">
        <div className="prose" dir="ltr">
          <ul>
            <li>Safety constraints are evaluated before any energy reduction.</li>
            <li>Absence of motion alone never stops ventilation; an invalid motion sensor counts as occupied.</li>
            <li>The crusher start permission needs airflow, hood velocity, room pressure and fan feedback proven together for the proving time.</li>
            <li>Short dips are filtered by delays; alarms use hysteresis so they do not chatter.</li>
            <li>Critical alarms latch. Acknowledging silences; only cause gone + acknowledged + reset clears.</li>
            <li>A manual minimum speed can add ventilation. It cannot reduce it below what the controller requires.</li>
            <li>After a fault the start request must be released before a new start.</li>
          </ul>
        </div>
      </Panel>
    </>
  );
}

function Fishbone() {
  const top = FISHBONE.slice(0, 3);
  const bottom = FISHBONE.slice(3);
  const xs = [150, 410, 670];
  return (
    <Panel title="Cause-and-effect (fishbone) diagram" note="Categories and causes are those given in the source document. Identifiers are added here to link them to the risk register and diagnostics.">
      <svg viewBox="0 0 1000 360" className="diagram" role="img" aria-label={`Fishbone diagram. Effect: ${FISHBONE_EFFECT}. Categories: ${FISHBONE.map((c) => c.name).join(', ')}.`}>
        <ArrowDefs />
        <path d="M30 180H836" className="dg-line" strokeWidth={2} markerEnd="url(#dg-arrow)" />
        <rect x={842} y={150} width={148} height={60} rx={3} className="dg-box dg-box-critical" />
        <text x={916} y={170} textAnchor="middle" className="dg-title">
          Effect
        </text>
        <text x={916} y={184} textAnchor="middle">
          Ventilation system does
        </text>
        <text x={916} y={196} textAnchor="middle">
          not perform as intended
        </text>
        {top.map((cat, i) => (
          <g key={cat.id}>
            <path d={`M${xs[i]! - 70} 40L${xs[i]! + 50} 180`} className="dg-line dg-line-accent" />
            <text x={xs[i]! - 74} y={30} className="dg-title">
              {cat.name}
            </text>
            {cat.causes.map((cause, j) => (
              <text key={cause.id} x={xs[i]! - 40 + j * 26} y={62 + j * 30}>
                {cause.id} · {cause.text}
              </text>
            ))}
          </g>
        ))}
        {bottom.map((cat, i) => (
          <g key={cat.id}>
            <path d={`M${xs[i]! - 70} 320L${xs[i]! + 50} 180`} className="dg-line dg-line-accent" />
            <text x={xs[i]! - 74} y={338} className="dg-title">
              {cat.name}
            </text>
            {cat.causes.map((cause, j) => (
              <text key={cause.id} x={xs[i]! - 40 + j * 26} y={304 - j * 30}>
                {cause.id} · {cause.text}
              </text>
            ))}
          </g>
        ))}
      </svg>
    </Panel>
  );
}

/* ------------------------------------------------------------------ */
/* Tables                                                              */
/* ------------------------------------------------------------------ */

const Kind = ({ kind }: { kind: RegisterKind }) => <span className={`kind kind-${kind}`}>{KIND_LABEL[kind]}</span>;

function Risks() {
  return (
    <Panel title="Risk register" note="Derived from the fishbone causes. The source lists a risk register as a heading without content, so no probability or impact scores are shown: none exist to quote.">
      <div className="table-wrap">
        <table data-testid="risk-table">
          <thead>
            <tr>
              <th>ID</th>
              <th>Risk</th>
              <th>Fishbone causes</th>
              <th>Consequence</th>
              <th>Mitigation in source</th>
              <th>Where to see it</th>
            </tr>
          </thead>
          <tbody>
            {RISKS.map((r) => (
              <tr key={r.id}>
                <td>{r.id}</td>
                <td>{r.risk}</td>
                <td>
                  {r.fishbone.map((id) => (
                    <div key={id}>
                      <span className="tag">{id}</span> {FISHBONE_BY_ID[id]?.text}
                    </div>
                  ))}
                </td>
                <td>{r.consequence}</td>
                <td>{r.sourceMitigation}</td>
                <td>{r.demonstration}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function EquipmentTab() {
  const cfg = useApp((s) => s.cfg);
  return (
    <>
      <Panel title="Equipment specification summary" note="No manufacturer, model or rating is taken from the source: it specifies none. Simulator values are demonstration assumptions.">
        <div className="table-wrap">
          <table data-testid="spec-table">
            <thead>
              <tr>
                <th>Item</th>
                <th>What the source states</th>
                <th>Value used in the simulator</th>
                <th>Basis</th>
              </tr>
            </thead>
            <tbody>
              {EQUIPMENT_SPECS.map((row) => (
                <tr key={row.item}>
                  <th scope="row">{row.item}</th>
                  <td>{row.sourceStatement}</td>
                  <td>{row.simulatorValue}</td>
                  <td>
                    <Kind kind={row.kind} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <Panel title="All model parameters (current values)">
        <div className="table-wrap" style={{ maxHeight: 420 }}>
          <table data-testid="param-table">
            <thead>
              <tr>
                <th>Parameter</th>
                <th className="num">Value</th>
                <th>Unit</th>
                <th>Basis</th>
                <th>Note</th>
              </tr>
            </thead>
            <tbody>
              {PARAM_META.map((p) => (
                <tr key={p.key}>
                  <td>{p.label.en}</td>
                  <td className="num">
                    <Num>{String(cfg[p.key])}</Num>
                  </td>
                  <td>
                    <Num>{p.unit}</Num>
                  </td>
                  <td>
                    <ProvenanceTag provenance={p.provenance} />
                  </td>
                  <td>{p.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}

function Trace() {
  return (
    <Panel title="Requirements traceability matrix" note="R = requirement from the source document. S = behaviour required of the simulator and offered as a design improvement.">
      <div className="table-wrap">
        <table data-testid="trace-table">
          <thead>
            <tr>
              <th>ID</th>
              <th>Requirement</th>
              <th>Origin</th>
              <th>Type</th>
              <th>Implemented in</th>
              <th>Verification</th>
            </tr>
          </thead>
          <tbody>
            {TRACEABILITY.map((r) => (
              <tr key={r.id}>
                <td>{r.id}</td>
                <td>{r.requirement}</td>
                <td>{r.source}</td>
                <td>
                  <Kind kind={r.kind} />
                </td>
                <td>{r.implementedIn}</td>
                <td>{r.verification}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function RegisterTable({ title, rows, effectHead, testId }: { title: string; rows: RegisterRow[]; effectHead: string; testId: string }) {
  return (
    <Panel title={title}>
      <div className="table-wrap">
        <table data-testid={testId}>
          <thead>
            <tr>
              <th>ID</th>
              <th>Type</th>
              <th>Topic</th>
              <th>Detail</th>
              <th>{effectHead}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.id}</td>
                <td>
                  <Kind kind={r.kind} />
                </td>
                <td>{r.topic}</td>
                <td>{r.detail}</td>
                <td>{r.effect}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function Registers() {
  return (
    <>
      <RegisterTable title="Discrepancies in the source" rows={DISCREPANCIES} effectHead="How the simulator handles it" testId="discrepancy-table" />
      <RegisterTable title="Simulation assumptions" rows={ASSUMPTIONS} effectHead="Effect" testId="assumption-table" />
      <RegisterTable title="Missing information" rows={MISSING} effectHead="Why it matters" testId="missing-table" />
      <RegisterTable title="Proposed improvements" rows={IMPROVEMENTS} effectHead="Where to see it" testId="improvement-table" />
    </>
  );
}

function Project() {
  const total = 56;
  return (
    <>
      <Panel title="Project phases as given in the source phase table" note="Bars are drawn from the stated start dates and durations. Gaps and overlaps are the source's own. No critical path is calculated: the source gives no task dependencies for this project.">
        <svg viewBox="0 0 900 190" className="diagram" role="img" aria-label={`Five project phases: ${PHASES.map((p) => `${p.name}, ${p.days} days from ${p.start}`).join('; ')}.`}>
          {[0, 14, 31, 45].map((d) => (
            <g key={d}>
              <line x1={300 + (d / total) * 470} x2={300 + (d / total) * 470} y1={14} y2={170} className="dg-line" strokeDasharray="2 3" />
              <text x={300 + (d / total) * 470 + 3} y={12}>
                {d === 0 ? '1 Aug' : d === 14 ? '15 Aug' : d === 31 ? '1 Sep' : '15 Sep'}
              </text>
            </g>
          ))}
          {PHASES.map((p, i) => (
            <g key={p.n}>
              <text x={292} y={38 + i * 30} textAnchor="end">
                {p.n}. {p.name}
              </text>
              <rect x={300 + (p.offset / total) * 470} y={26 + i * 30} width={(p.days / total) * 470} height={16} rx={2} className="dg-box dg-box-accent" />
              <text x={300 + ((p.offset + p.days) / total) * 470 + 5} y={38 + i * 30}>
                {p.days} d · {p.start}
              </text>
            </g>
          ))}
        </svg>
      </Panel>
      <div className="grid-2">
        <Panel title="The source gives the schedule in several ways">
          <div className="table-wrap">
            <table data-testid="schedule-variants">
              <tbody>
                {SCHEDULE_VARIANTS.map((v) => (
                  <tr key={v.label}>
                    <th scope="row">{v.label}</th>
                    <td>{v.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
        <Panel title="Schedule recommendations in the source">
          <div className="prose">
            <ul>
              <li>Add a contingency buffer of 7–10 days to the overall schedule.</li>
              <li>Identify alternative suppliers to limit delivery delays.</li>
              <li>Use predictive maintenance with an alert at 85 % filter loading.</li>
            </ul>
            <p>The budget is stated as 4,000 JOD in one place and 4,000–25,000 JOD in another. See discrepancy D-03.</p>
          </div>
        </Panel>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */

export function Workbench() {
  const { t, tp, lang } = useT();
  const [tab, setTab] = useState<TabId>('calc');
  return (
    <div className="page" data-testid="view-workbench">
      <div className="tabs" role="tablist" aria-label={t('nav.workbench')}>
        {TABS.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} className={`tab ${tab === item.id ? 'tab-active' : ''}`} onClick={() => setTab(item.id)} data-testid={`wb-tab-${item.id}`}>
            {tp(item.label)}
          </button>
        ))}
      </div>
      {lang === 'ar' && <p className="callout">{t('arabicDocsNote')}</p>}
      <div className="page" role="tabpanel" dir="ltr" lang="en" data-testid={`wb-panel-${tab}`}>
        {tab === 'calc' && <Calculators />}
        {tab === 'architecture' && <Architecture />}
        {tab === 'logic' && <StateDiagram />}
        {tab === 'fishbone' && <Fishbone />}
        {tab === 'risks' && <Risks />}
        {tab === 'equipment' && <EquipmentTab />}
        {tab === 'trace' && <Trace />}
        {tab === 'registers' && <Registers />}
        {tab === 'project' && <Project />}
      </div>
    </div>
  );
}
