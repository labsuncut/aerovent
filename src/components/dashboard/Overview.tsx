import { useMemo } from 'react';
import { activeAlarms, resetReadiness } from '../../engineering/alarms';
import { classifyAgainstSetpoint, classifyHigh, classifyPressure, deriveMeasurements } from '../../engineering/measurements';
import { savingsPercent } from '../../engineering/energy';
import { useT } from '../../localization/i18n';
import { ALARM_TEXT, STATE_NAMES } from '../../localization/strings';
import { actions, useApp } from '../../state/store';
import type { EquipmentId, OperatingState, Status, TelemetrySample } from '../../types';
import { fmt, fmtClock, fmtDuration } from '../../utilities/format';
import { TrendChart } from '../common/TrendChart';
import { Num, Panel, Readout, StatusBadge, StatusGlyph, trendOf } from '../common/ui';
import { EQUIPMENT, equipmentLive, isRamping, softenWhileRamping } from '../laboratory/equipment';
import { Inspector, LabTwin } from '../laboratory/LabTwin';

export const MODE_STATUS: Record<OperatingState, Status> = {
  INIT: 'unverified',
  STANDBY: 'normal',
  OCCUPIED: 'normal',
  PRESTART: 'unverified',
  ACTIVE: 'normal',
  ELEVATED: 'warning',
  PURGE: 'normal',
  MAINT_REQUIRED: 'warning',
  FAULT: 'critical',
  EMERGENCY: 'critical',
  RECOVERY: 'unverified',
};

const CONDITION_ITEMS: EquipmentId[] = ['fan', 'hood', 'generalExhaust', 'prefilter', 'carbon', 'hepa', 'sensRoomDp', 'sensDust', 'sensMotion', 'sensFlow'];

const tail = <K extends keyof TelemetrySample>(history: readonly TelemetrySample[], key: K, n = 8): (number | null)[] => history.slice(-n).map((h) => h[key] as number | null);

export function ModeCard() {
  const { t, tp, reason } = useT();
  const control = useApp((s) => s.sim.control);
  const simT = useApp((s) => s.sim.t);
  const request = useApp((s) => s.sim.inputs.crusherRequest);
  const status = MODE_STATUS[control.mode];
  const proofs: [string, boolean][] = [
    [t('proofFan'), control.proving.fan],
    [t('proofFlow'), control.proving.flow],
    [t('proofHood'), control.proving.hood],
    [t('proofPressure'), control.proving.pressure],
  ];
  return (
    <Panel className={`mode-card mode-${status}`} title={t('mode')}>
      <div className="mode-name" data-testid="mode" data-mode={control.mode}>
        <StatusGlyph status={status} size={16} />
        <span>{tp(STATE_NAMES[control.mode])}</span>
      </div>
      <p className="mode-since">
        {t('since')} <Num>{fmtDuration(simT - control.modeSince)}</Num>
      </p>
      <h3 className="subhead">{t('decision')}</h3>
      <p className="reason" data-testid="reason" aria-live="polite">
        {reason(control.reason)}
      </p>
      <h3 className="subhead">{t('permit')}</h3>
      <p className={`permit ${control.permit ? 'permit-on' : 'permit-off'}`} data-testid="permit" data-permit={control.permit}>
        <StatusGlyph status={control.permit ? 'normal' : request ? 'warning' : 'offline'} />
        <span>{control.permit ? t('permitGranted') : t('permitWithheld')}</span>
        <span className="permit-crusher">
          {t('crusher')}: {control.crusherRunning ? t('crusherRunning') : request ? t('crusherRequested') : t('crusherStopped')}
        </span>
      </p>
      <ul className="proofs">
        {proofs.map(([label, ok]) => (
          <li key={label} className={ok ? 'proof-ok' : 'proof-no'}>
            <span className="proof-mark" aria-hidden="true">
              {ok ? '✓' : '○'}
            </span>
            <span>{label}</span>
            <span className="proof-state">{ok ? t('proven') : t('notProven')}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export function AlarmSummary() {
  const { t, tp, tr } = useT();
  const alarms = useApp((s) => s.sim.alarms);
  const active = useMemo(() => activeAlarms(alarms).sort((a, b) => (a.severity === b.severity ? b.raisedAt - a.raisedAt : a.severity === 'critical' ? -1 : 1)), [alarms]);
  const readiness = useMemo(() => resetReadiness(alarms), [alarms]);
  const hasLatched = readiness.causePresent.length + readiness.unacknowledged.length > 0 || readiness.ready;
  const codes = (list: string[]): string => list.join(', ');
  return (
    <Panel
      title={
        <>
          {t('activeAlarms')} <Num className="count" >{active.length}</Num>
        </>
      }
      actions={
        <>
          <button type="button" className="btn" onClick={() => actions.command({ type: 'ackAll' })} disabled={!active.some((a) => !a.acknowledged)} data-testid="ack-all">
            {t('ackAll')}
          </button>
          <button type="button" className="btn" onClick={() => actions.command({ type: 'reset' })} disabled={!hasLatched} data-testid="reset-faults">
            {t('resetFaults')}
          </button>
        </>
      }
      className="alarm-summary"
    >
      {active.length === 0 ? (
        <p className="empty">
          <StatusGlyph status="normal" /> {t('noActiveAlarms')}
        </p>
      ) : (
        <ul className="alarm-list" data-testid="active-alarm-list">
          {active.slice(0, 7).map((a) => (
            <li key={a.id} className={`alarm alarm-${a.severity} ${a.acknowledged ? 'alarm-acked' : 'alarm-unacked'}`} data-code={a.code}>
              <StatusGlyph status={a.severity} />
              <div className="alarm-main">
                <span className="alarm-desc">{tp(ALARM_TEXT[a.code].desc)}</span>
                <span className="alarm-meta">
                  <Num>{a.id}</Num> · <Num>{fmtClock(a.raisedAt)}</Num> · {tr(EQUIPMENT[a.component].name)} · {a.acknowledged ? t('acked') : t('unacked')}
                </span>
              </div>
              {!a.acknowledged && (
                <button type="button" className="btn btn-small" onClick={() => actions.command({ type: 'ack', id: a.id })}>
                  {t('ack')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {hasLatched && (
        <p className="reset-hint" data-testid="reset-hint">
          {readiness.ready ? (
            t('resetReady')
          ) : (
            <>
              {readiness.causePresent.length > 0 && (
                <span>
                  {t('resetHintCause')} <Num>{codes(readiness.causePresent)}</Num>.{' '}
                </span>
              )}
              {readiness.unacknowledged.length > 0 && (
                <span>
                  {t('resetHintAck')} <Num>{codes(readiness.unacknowledged)}</Num>.
                </span>
              )}
            </>
          )}
        </p>
      )}
    </Panel>
  );
}

function EquipmentCondition() {
  const { t, tr } = useT();
  const sim = useApp((s) => s.sim);
  const cfg = useApp((s) => s.cfg);
  const selected = useApp((s) => s.selected);
  const m = useMemo(() => deriveMeasurements(sim.sensors, cfg), [sim.sensors, cfg]);
  return (
    <Panel title={t('equipment')} className="equip-condition">
      <ul className="cond-list">
        {CONDITION_ITEMS.map((id) => {
          const live = equipmentLive(id, sim, cfg, m);
          return (
            <li key={id}>
              <button type="button" className={`cond ${selected === id ? 'cond-selected' : ''}`} onClick={() => actions.select(id)}>
                <span>{tr(EQUIPMENT[id].name)}</span>
                <StatusBadge status={live.status} />
              </button>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function KpiGrid() {
  const { t } = useT();
  const sim = useApp((s) => s.sim);
  const cfg = useApp((s) => s.cfg);
  const m = useMemo(() => deriveMeasurements(sim.sensors, cfg), [sim.sensors, cfg]);
  const c = sim.control;
  const h = sim.history;
  const hoodActive = c.levDamperCmd > 0.5;
  // While the fan is still ramping to a new setpoint a low value is "not yet proven", not a fault.
  const ramping = isRamping(c);
  const soften = (s: Status): Status => softenWhileRamping(s, ramping);
  const flowStatus = soften(classifyAgainstSetpoint(m.qGeneral, c.genSetpointM3h));
  const hoodStatus: Status = hoodActive ? soften(classifyAgainstSetpoint(m.hoodVel, cfg.hoodVelocityTarget)) : m.hoodVel === null ? 'unverified' : 'normal';
  const pStatus = soften(classifyPressure(m.roomDp, cfg.pressureMinPa, cfg.pressureMaxPa));
  const fanFollow: Status = m.fanSpeed === null ? 'unverified' : sim.alarms.records.some((a) => a.status === 'active' && a.code === 'FAN_FAIL') ? 'critical' : 'normal';
  const maxLoad = Math.max(c.filterEst.pre ?? 0, c.filterEst.hepa ?? 0, sim.plant.carbon.saturation);
  const filterStatus: Status = c.filterEst.pre === null || c.filterEst.hepa === null ? 'unverified' : maxLoad >= 0.97 ? 'critical' : maxLoad * 100 >= cfg.filterMaintPct ? 'warning' : 'normal';
  const saving = savingsPercent(sim.energy.baselineKwh, sim.energy.smartKwh);
  const pSpan = 30;
  const pPos = (v: number): number => (v + pSpan) / pSpan;
  return (
    <div className="kpi-grid">
      <Readout testId="kpi-airflow" label={t('kpi.airflow')} value={m.qGeneral} unit="m³/h" status={flowStatus} trend={trendOf(tail(h, 'qGeneral'), 25)} sub={<>{t('setpoint')} <Num>{fmt(c.genSetpointM3h)}</Num></>} bar={{ pos: m.qGeneral === null ? null : m.qGeneral / (c.genSetpointM3h * 1.5), lo: 0.9 / 1.5, hi: 1.1 / 1.5 }} />
      <Readout testId="kpi-ach" label={t('kpi.ach')} value={m.ach} decimals={1} unit="ACH" status={flowStatus} trend={trendOf(tail(h, 'ach'), 0.25)} sub={<>{t('target')} <Num>{fmt(cfg.achTarget, 1)}</Num> · {t('setpoint')} <Num>{fmt(c.genSetpointM3h / cfg.roomVolumeM3, 1)}</Num></>} />
      <Readout testId="kpi-pressure" label={t('kpi.pressure')} value={m.roomDp} decimals={1} unit="Pa" status={pStatus} trend={trendOf(tail(h, 'roomDp'), 0.6)} sub={<>{t('range')} <Num>{fmt(cfg.pressureMinPa)} … {fmt(cfg.pressureMaxPa)}</Num></>} bar={{ pos: m.roomDp === null ? null : pPos(m.roomDp), lo: pPos(cfg.pressureMinPa), hi: pPos(cfg.pressureMaxPa) }} />
      <Readout testId="kpi-hood" label={t('kpi.hood')} value={m.hoodVel} decimals={2} unit="m/s" status={hoodStatus} trend={trendOf(tail(h, 'hoodVel'), 0.05)} sub={<>{t('target')} <Num>{fmt(cfg.hoodVelocityTarget, 1)}</Num>{hoodActive ? '' : ' · damper closed'}</>} bar={{ pos: m.hoodVel === null ? null : m.hoodVel / (cfg.hoodVelocityTarget * 1.5), lo: 0.9 / 1.5, hi: 1.15 / 1.5 }} />
      <Readout testId="kpi-fan" label={t('kpi.fan')} value={m.fanSpeed === null ? null : m.fanSpeed * 100} unit="%" status={fanFollow} tag={t('feedback')} trend={trendOf(tail(h, 'speedFb'), 0.01)} sub={<>{t('command')} <Num>{fmt(c.speedCmd * 100)} %</Num></>} bar={{ pos: m.fanSpeed, lo: Math.max(0, c.speedCmd - 0.03), hi: Math.min(1, c.speedCmd + 0.03) }} />
      <Readout testId="kpi-dust" label={t('kpi.dust')} value={m.dust} decimals={2} unit="mg/m³" status={classifyHigh(m.dust, cfg.dustWarn, cfg.dustCrit)} trend={trendOf(tail(h, 'dust'), 0.05)} sub={<>{t('demoLimit')} <Num>{fmt(cfg.dustWarn, 1)} / {fmt(cfg.dustCrit, 1)}</Num></>} bar={{ pos: m.dust === null ? null : m.dust / (cfg.dustCrit * 1.2), lo: 0, hi: cfg.dustWarn / (cfg.dustCrit * 1.2) }} />
      <Readout testId="kpi-voc" label={t('kpi.voc')} value={m.voc} decimals={1} unit="idx" status={classifyHigh(m.voc, cfg.vocWarn, cfg.vocWarn * 4)} tag={t('illustrative')} trend={trendOf(tail(h, 'voc'), 0.3)} sub={<>{t('demoLimit')} <Num>{fmt(cfg.vocWarn)}</Num></>} />
      <Readout testId="kpi-temp" label={t('kpi.temp')} value={m.temp} decimals={1} unit="°C" status={classifyHigh(m.temp, cfg.tempWarn, cfg.tempCrit)} trend={trendOf(tail(h, 'temp'), 0.1)} sub={<>{t('demoLimit')} <Num>{fmt(cfg.tempWarn)} / {fmt(cfg.tempCrit)}</Num></>} />
      <Readout testId="kpi-filters" label={t('kpi.filters')} value={c.filterEst.pre === null ? null : maxLoad * 100} unit="%" status={filterStatus} sub={<>pre <Num>{fmt(c.filterEst.pre === null ? null : c.filterEst.pre * 100)}</Num> · C <Num>{fmt(sim.plant.carbon.saturation * 100)}</Num> · HEPA <Num>{fmt(c.filterEst.hepa === null ? null : c.filterEst.hepa * 100)}</Num></>} bar={{ pos: maxLoad, lo: 0, hi: cfg.filterMaintPct / 100 }} />
      <Readout testId="kpi-power" label={t('kpi.power')} value={sim.plant.powerKw} decimals={2} unit="kW" status="normal" trend={trendOf(tail(h, 'powerKw'), 0.02)} sub={<>{t('baseline')} <Num>{fmt(sim.energy.baselinePowerKw, 2)} kW</Num></>} bar={{ pos: sim.plant.powerKw / cfg.fanRatedPowerKw }} />
      <Readout testId="kpi-energy" label={t('kpi.energy')} value={sim.energy.smartKwh} decimals={3} unit="kWh" status="normal" sub={<>{t('baseline')} <Num>{fmt(sim.energy.baselineKwh, 3)}</Num>{saving !== null && <> · <Num>{saving >= 0 ? '−' : '+'}{fmt(Math.abs(saving))} %</Num></>}</>} />
      <Readout testId="kpi-exhaust" label={t('kpi.exhaust')} value={m.qTotal} unit="m³/h" status={m.qTotal === null ? 'unverified' : 'normal'} sub={<>{t('hoodLev')} <Num>{fmt(m.qLev)}</Num> · {t('supply')} <Num>{fmt(sim.plant.qSupplyM3h)}</Num></>} />
    </div>
  );
}

export function Trends() {
  const { t } = useT();
  const history = useApp((s) => s.sim.history);
  const cfg = useApp((s) => s.cfg);
  const view = useMemo(() => {
    const window = history.slice(-450);
    return {
      times: window.map((h) => h.t),
      qGeneral: window.map((h) => h.qGeneral),
      qLev: window.map((h) => h.qLev),
      roomDp: window.map((h) => h.roomDp),
      dust: window.map((h) => h.dust),
      cmd: window.map((h) => h.speedCmd * 100),
      fb: window.map((h) => (h.speedFb === null ? null : h.speedFb * 100)),
      temp: window.map((h) => h.temp),
    };
  }, [history]);
  return (
    <div className="trend-grid">
      <TrendChart title={t('trend.airflow')} times={view.times} yMin={0} series={[{ key: 'g', label: t('general'), color: 'var(--series-1)', values: view.qGeneral }, { key: 'l', label: t('hoodLev'), color: 'var(--series-2)', values: view.qLev, dash: '5 3' }]} lines={[{ y: cfg.roomVolumeM3 * cfg.achTarget, label: `${cfg.achTarget} ACH`, tone: 'target' }]} />
      <TrendChart title={t('trend.pressure')} times={view.times} decimals={1} yMax={0} series={[{ key: 'p', label: 'ΔP', color: 'var(--series-1)', values: view.roomDp }]} band={{ lo: cfg.pressureMinPa, hi: cfg.pressureMaxPa }} />
      <TrendChart title={t('trend.fan')} times={view.times} yMin={0} yMax={100} series={[{ key: 'c', label: t('command'), color: 'var(--series-3)', values: view.cmd, dash: '5 3' }, { key: 'f', label: t('feedback'), color: 'var(--series-1)', values: view.fb }]} />
      <TrendChart title={t('trend.dust')} times={view.times} decimals={2} yMin={0} series={[{ key: 'd', label: t('kpi.dust'), color: 'var(--series-4)', values: view.dust }]} lines={[{ y: cfg.dustWarn, label: t('demoLimit'), tone: 'warning' }]} />
    </div>
  );
}

export function Overview() {
  const { t } = useT();
  return (
    <div className="overview">
      <div className="overview-top">
        <ModeCard />
        <Panel title={t('twin')} className="twin-panel">
          <LabTwin />
        </Panel>
        <div className="overview-side">
          <AlarmSummary />
          <Panel className="inspector-panel">
            <Inspector />
          </Panel>
        </div>
      </div>
      <KpiGrid />
      <div className="overview-bottom">
        <Panel title={t('trends')} className="trends-panel">
          <Trends />
        </Panel>
        <EquipmentCondition />
      </div>
    </div>
  );
}
