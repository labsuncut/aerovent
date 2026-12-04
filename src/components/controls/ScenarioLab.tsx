import { PARAM_META } from '../../configuration/defaults';
import { FREE_SCENARIO, SCENARIO_BY_ID, SCENARIOS } from '../../engineering/scenarios';
import { SENSOR_IDS } from '../../engineering/sensors';
import { useT } from '../../localization/i18n';
import { STATE_NAMES } from '../../localization/strings';
import { actions, useApp } from '../../state/store';
import type { SensorFault, SensorId } from '../../types';
import { fmtClock } from '../../utilities/format';
import { Num, Panel, ParamField, Slider, StatusGlyph, Toggle } from '../common/ui';
import { AlarmSummary, MODE_STATUS, ModeCard, Trends } from '../dashboard/Overview';
import { LabTwin } from '../laboratory/LabTwin';

const SENSOR_LABEL: Record<SensorId, readonly [string, string]> = {
  motion: ['Motion', 'الحركة'],
  dust: ['Dust', 'الغبار'],
  voc: ['VOC', 'المركبات المتطايرة'],
  temp: ['Temperature', 'الحرارة'],
  roomDp: ['Room ΔP', 'فرق ضغط الغرفة'],
  flowTotal: ['Duct airflow', 'تدفق القناة'],
  hoodVel: ['Hood velocity', 'سرعة الهود'],
  dpPre: ['Pre-filter ΔP', 'ف.ض الفلتر الأولي'],
  dpCarbon: ['Carbon ΔP', 'ف.ض الكربون'],
  dpHepa: ['HEPA ΔP', 'ف.ض HEPA'],
  fanSpeed: ['Fan speed feedback', 'السرعة الراجعة للمروحة'],
};

function ScenarioList() {
  const { t, tr } = useT();
  const current = useApp((s) => s.sim.scenario.id);
  return (
    <Panel title={t('scenarios')} className="scenario-list-panel">
      <ol className="scenario-list">
        {[...SCENARIOS, FREE_SCENARIO].map((sc) => (
          <li key={sc.id} className={current === sc.id ? 'scenario scenario-current' : 'scenario'}>
            <button type="button" onClick={() => actions.loadScenario(sc.id, sc.id !== 'free')} data-testid={`scenario-${sc.id}`} aria-pressed={current === sc.id}>
              <Num className="scenario-index">{sc.index === 0 ? '∞' : String(sc.index).padStart(2, '0')}</Num>
              <span className="scenario-text">
                <strong>{tr(sc.name)}</strong>
                <span>{tr(sc.summary)}</span>
              </span>
              <span className="scenario-load">{current === sc.id ? t('loaded') : t('load')}</span>
            </button>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

function Narration() {
  const { t, tr } = useT();
  const scenario = useApp((s) => s.sim.scenario);
  const simT = useApp((s) => s.sim.t);
  const guided = useApp((s) => s.guided);
  const def = SCENARIO_BY_ID[scenario.id] ?? FREE_SCENARIO;
  const next = def.events[scenario.cursor];
  const notes = scenario.notes.slice().reverse();
  return (
    <Panel
      title={t('narration')}
      className="narration-panel"
      actions={<Toggle label={t('guided')} checked={guided} onChange={actions.setGuided} testId="guided-toggle" />}
    >
      <p className="expect">
        <strong>{tr(def.name)}</strong> — {t('scenarioExpect')}: {tr(def.expect)}
      </p>
      {guided &&
        (notes.length === 0 ? (
          <p className="empty">{t('narrationEmpty')}</p>
        ) : (
          <ol className="notes" data-testid="narration" aria-live="polite">
            {notes.map((n, i) => (
              <li key={`${n.t}-${i}`} className={i === 0 ? 'note note-latest' : 'note'}>
                <Num className="note-time">{fmtClock(n.t)}</Num>
                <span>{tr(n.note)}</span>
              </li>
            ))}
          </ol>
        ))}
      {next && (
        <p className="upcoming">
          {t('upcoming')} <Num>{fmtClock(next.t)}</Num> (<Num>{Math.max(0, Math.ceil(next.t - simT))} s</Num>)
        </p>
      )}
    </Panel>
  );
}

function ManualInputs() {
  const { t, tp } = useT();
  const inputs = useApp((s) => s.sim.inputs);
  const clamped = useApp((s) => s.sim.control.manualClamped);
  const set = actions.setInputs;
  return (
    <Panel title={t('manual')} className="manual-panel" note={t('manualNote')}>
      <div className="manual-grid">
        <div className="manual-col">
          <Slider label={t('occupants')} value={inputs.occupants} min={0} max={6} step={1} unit="" onChange={(v) => set({ occupants: v })} testId="in-occupants" />
          <Toggle label={t('crusherRequest')} checked={inputs.crusherRequest} onChange={(v) => set({ crusherRequest: v })} testId="in-crusher" />
          <Slider label={t('dustMult')} value={inputs.dustGenMultiplier} min={0} max={12} step={0.5} unit="×" decimals={1} onChange={(v) => set({ dustGenMultiplier: v })} />
          <Slider label={t('extraHeat')} value={inputs.extraHeatKw} min={0} max={12} step={0.5} unit="kW" decimals={1} onChange={(v) => set({ extraHeatKw: v })} />
          <Slider label={t('filterAccel')} value={inputs.filterLoadAccel} min={1} max={1000} step={1} unit="×" onChange={(v) => set({ filterLoadAccel: v })} />
        </div>
        <div className="manual-col">
          <Slider label={t('obstruction')} value={inputs.ductObstruction * 100} min={0} max={90} step={1} unit="%" onChange={(v) => set({ ductObstruction: v / 100 })} testId="in-obstruction" />
          <Slider label={t('supplyBias')} value={inputs.supplyBiasM3h} min={-300} max={300} step={10} unit="m³/h" onChange={(v) => set({ supplyBiasM3h: v })} />
          <Slider label={t('manualMin')} value={inputs.manualMinSpeedPct} min={0} max={100} step={1} unit="%" onChange={(v) => set({ manualMinSpeedPct: v })} testId="in-manual-min" />
          {clamped && (
            <p className="clamp-note" role="status" data-testid="manual-clamped">
              <StatusGlyph status="warning" /> {t('manualClamped')}
            </p>
          )}
          <Toggle label={t('doorOpen')} checked={inputs.doorOpen} onChange={(v) => set({ doorOpen: v })} />
          <Toggle label={t('noise')} checked={inputs.noiseEnabled} onChange={(v) => set({ noiseEnabled: v })} />
          <Toggle label={t('fanFault')} checked={inputs.fanFault} onChange={(v) => set({ fanFault: v })} tone="danger" testId="in-fan-fault" />
          <Toggle label={t('emergencyInput')} checked={inputs.emergency} onChange={(v) => set({ emergency: v })} tone="danger" testId="in-emergency" />
        </div>
      </div>
      <h3 className="subhead">{t('sensorFaults')}</h3>
      <div className="sensor-faults">
        {SENSOR_IDS.map((id) => (
          <label key={id} className="sensor-fault">
            <span>{tp(SENSOR_LABEL[id])}</span>
            <select value={inputs.sensorFaults[id]} onChange={(e) => actions.setSensorFault(id, e.target.value as SensorFault)} data-testid={`fault-${id}`} className={inputs.sensorFaults[id] === 'ok' ? '' : 'select-fault'}>
              <option value="ok">{t('fault.ok')}</option>
              <option value="frozen">{t('fault.frozen')}</option>
              <option value="failed">{t('fault.failed')}</option>
            </select>
          </label>
        ))}
      </div>
    </Panel>
  );
}

function Timeline() {
  const { t, tp, reason } = useT();
  const timeline = useApp((s) => s.sim.timeline);
  const rows = timeline.slice().reverse();
  return (
    <Panel title={t('timeline')} className="timeline-panel">
      {rows.length === 0 ? (
        <p className="empty">{t('timelineEmpty')}</p>
      ) : (
        <ol className="timeline" data-testid="timeline">
          {rows.map((tr, i) => (
            <li key={`${tr.t}-${i}`} className={`tl tl-${MODE_STATUS[tr.to]}`}>
              <Num className="tl-time">{fmtClock(tr.t)}</Num>
              <span className="tl-states">
                <span className="tl-from">{tp(STATE_NAMES[tr.from])}</span>
                <span aria-hidden="true"> → </span>
                <strong>
                  <StatusGlyph status={MODE_STATUS[tr.to]} size={10} /> {tp(STATE_NAMES[tr.to])}
                </strong>
              </span>
              <span className="tl-reason">{reason(tr.reason)}</span>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}

function DemoParams() {
  const { t } = useT();
  const params = PARAM_META.filter((p) => p.demo && p.group !== 'economics');
  return (
    <Panel
      title={t('demoParams')}
      className="params-panel"
      actions={
        <button type="button" className="btn" onClick={actions.restoreDefaults}>
          {t('restoreDefaults')}
        </button>
      }
    >
      <div className="param-grid">
        {params.map((p) => (
          <ParamField key={p.key} paramKey={p.key} />
        ))}
      </div>
    </Panel>
  );
}

export function ScenarioLab() {
  const { t } = useT();
  return (
    <div className="scenario-lab">
      <div className="lab-left">
        <ScenarioList />
      </div>
      <div className="lab-center">
        <Narration />
        <Panel title={t('twin')} className="twin-panel">
          <LabTwin />
        </Panel>
        <Panel title={t('trends')}>
          <Trends />
        </Panel>
        <Timeline />
      </div>
      <div className="lab-right">
        <ModeCard />
        <AlarmSummary />
        <ManualInputs />
        <DemoParams />
      </div>
    </div>
  );
}
