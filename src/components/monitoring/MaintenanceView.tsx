import { isAlarmActive } from '../../engineering/alarms';
import { CTRL } from '../../engineering/controller';
import { remainingHoursEstimate } from '../../engineering/filtration';
import { deriveMeasurements, signalStatus } from '../../engineering/measurements';
import { SENSOR_IDS } from '../../engineering/sensors';
import { FISHBONE_BY_ID } from '../../configuration/registers';
import { useT } from '../../localization/i18n';
import { actions, useApp } from '../../state/store';
import type { AlarmCode, SensorId, Status } from '../../types';
import { fmt, fmtClock, fmtDuration } from '../../utilities/format';
import { Num, Panel, StatusBadge } from '../common/ui';
import { EQUIPMENT } from '../laboratory/equipment';

const SENSOR_NAMES: Record<SensorId, readonly [string, string]> = {
  motion: ['Motion / occupancy', 'الحركة / الإشغال'],
  dust: ['Dust concentration', 'تركيز الغبار'],
  voc: ['VOC indicator', 'مؤشر المركبات المتطايرة'],
  temp: ['Temperature', 'الحرارة'],
  roomDp: ['Room differential pressure', 'فرق ضغط الغرفة'],
  flowTotal: ['Total exhaust airflow', 'إجمالي تدفق السحب'],
  hoodVel: ['Hood face velocity', 'سرعة وجه الهود'],
  dpPre: ['Pre-filter ΔP', 'فرق ضغط الفلتر الأولي'],
  dpCarbon: ['Carbon filter ΔP', 'فرق ضغط فلتر الكربون'],
  dpHepa: ['HEPA ΔP', 'فرق ضغط HEPA'],
  fanSpeed: ['Fan speed feedback', 'راجع سرعة المروحة'],
};

const SENSOR_UNITS: Record<SensorId, [string, number]> = {
  motion: ['', 0],
  dust: ['mg/m³', 2],
  voc: ['idx', 0],
  temp: ['°C', 1],
  roomDp: ['Pa', 1],
  flowTotal: ['m³/h', 0],
  hoodVel: ['m/s', 2],
  dpPre: ['Pa', 0],
  dpCarbon: ['Pa', 0],
  dpHepa: ['Pa', 0],
  fanSpeed: ['%', 0],
};

interface Diagnostic {
  symptom: readonly [string, string];
  causes: readonly [string, string];
  consequence: readonly [string, string];
  fishbone: string[];
  alarms: AlarmCode[];
}

const DIAGNOSTICS: Diagnostic[] = [
  {
    symptom: ['Fan speed rising while airflow only holds', 'سرعة المروحة ترتفع والتدفق ثابت فقط'],
    causes: ['Filters loading; duct obstruction', 'تحميل الفلاتر؛ انسداد القناة'],
    consequence: ['More energy for the same airflow; trim authority eventually runs out', 'طاقة أكثر لنفس التدفق؛ ينتهي هامش التصحيح في النهاية'],
    fishbone: ['F-M2', 'F-E2', 'F-D1'],
    alarms: ['FILTER_PRE_MAINT', 'FILTER_HEPA_MAINT', 'AIRFLOW_DEV'],
  },
  {
    symptom: ['Airflow and hood velocity below setpoint at high fan speed', 'التدفق وسرعة الهود دون نقطة الضبط عند سرعة مروحة عالية'],
    causes: ['Blocked filter or duct; under-sized fan', 'فلتر أو قناة مسدودة؛ مروحة صغيرة'],
    consequence: ['Extraction not proven; crusher permission removed', 'السحب غير مُثبت؛ يُسحب إذن الكسارة'],
    fishbone: ['F-Q1', 'F-Q2', 'F-D2'],
    alarms: ['AIRFLOW_LOW', 'HOOD_VEL_LOW', 'FILTER_BLOCKED', 'EXTRACTION_NOT_PROVEN'],
  },
  {
    symptom: ['Fan feedback does not follow the command', 'راجع المروحة لا يتبع الأمر'],
    causes: ['Motor, drive or belt failure', 'عطل في المحرك أو المغير أو السير'],
    consequence: ['Fault state; start inhibited until reset and recovery checks', 'حالة عطل؛ يُمنع التشغيل حتى إعادة الضبط وفحوص الاستعادة'],
    fishbone: ['F-Q3', 'F-Q1'],
    alarms: ['FAN_FAIL'],
  },
  {
    symptom: ['Room pressure outside −12 to −5 Pa', 'ضغط الغرفة خارج −12 إلى −5 باسكال'],
    causes: ['Supply and exhaust out of balance; door held open; leakage changed', 'عدم توازن التزويد والسحب؛ باب مفتوح؛ تغيّر التسرب'],
    consequence: ['Containment not assured; warning, then critical if it persists', 'الاحتواء غير مضمون؛ تحذير ثم حرج إن استمر'],
    fishbone: ['F-D3'],
    alarms: ['PRESSURE_DEV', 'PRESSURE_CRIT'],
  },
  {
    symptom: ['Carbon capacity used up while ΔP stays normal', 'استُنفدت سعة الكربون وفرق الضغط طبيعي'],
    causes: ['Adsorption saturation; long replacement interval', 'تشبع الامتزاز؛ فترة استبدال طويلة'],
    consequence: ['Gas removal no longer credited; maintenance notification', 'لا يُحتسب إزالة الغازات؛ إشعار صيانة'],
    fishbone: ['F-M2', 'F-Q2'],
    alarms: ['CARBON_SAT'],
  },
  {
    symptom: ['A reading stops changing or disappears', 'قراءة تتوقف عن التغير أو تختفي'],
    causes: ['Sensor failure, wiring, fouling; no calibration routine', 'عطل حساس، توصيلات، اتساخ؛ لا برنامج معايرة'],
    consequence: ['Value treated as unknown, never as normal; fail-safe action', 'تُعامل القيمة كمجهولة لا كطبيعية؛ إجراء آمن'],
    fishbone: ['F-M3'],
    alarms: ['SENSOR_MOTION', 'SENSOR_DUST', 'SENSOR_VOC', 'SENSOR_TEMP', 'SENSOR_ROOMDP', 'SENSOR_FLOW', 'SENSOR_HOODVEL', 'SENSOR_FILTERDP', 'SENSOR_FANSPEED'],
  },
];

function loadStatus(fraction: number | null, thresholdPct: number): Status {
  if (fraction === null) return 'unverified';
  if (fraction >= CTRL.blockedLoading) return 'critical';
  if (fraction * 100 >= thresholdPct) return 'warning';
  return 'normal';
}

function FilterCard({ id, fraction, estimated, dp, ratePerHour }: { id: 'prefilter' | 'carbon' | 'hepa'; fraction: number | null; estimated: boolean; dp: number | null; ratePerHour: number }) {
  const { t, tr } = useT();
  const threshold = useApp((s) => s.cfg.filterMaintPct);
  const crusherRunning = useApp((s) => s.sim.control.crusherRunning);
  const status = loadStatus(fraction, threshold);
  const rul = fraction === null ? null : remainingHoursEstimate(fraction, ratePerHour, threshold);
  return (
    <Panel title={tr(EQUIPMENT[id].name)} actions={<StatusBadge status={status} />}>
      <div className="result">
        <span>
          {id === 'carbon' ? t('saturation') : t('loading')} <span className="tag">{estimated ? t('estFromDp') : t('modelEstimate')}</span>
        </span>
        <span>
          <Num>{fraction === null ? '—' : fmt(fraction * 100, 0)}</Num> <span className="result-unit">%</span>
        </span>
      </div>
      <div className={`meter ${status === 'warning' ? 'meter-warning' : status === 'critical' ? 'meter-critical' : ''}`} role="img" aria-label={`${fmt((fraction ?? 0) * 100, 0)} %`}>
        <span style={{ width: `${Math.min(100, (fraction ?? 0) * 100)}%` }} />
        <i className="meter-mark" style={{ left: `${threshold}%` }} />
      </div>
      <div className="result">
        <span>{t('dpAcross')}</span>
        <span>
          <Num>{fmt(dp, 0)}</Num> <span className="result-unit">Pa</span>
        </span>
      </div>
      <div className="result">
        <span>
          {t('rul')} <span className="tag">{t('modelEstimate')}</span>
        </span>
        {rul === null ? (
          <span className="result-unit">{t('rulNone')}</span>
        ) : (
          <span>
            <Num>{fmtDuration(rul * 3600)}</Num>
          </span>
        )}
      </div>
      <div className="panel-actions" style={{ marginTop: 8 }}>
        <button type="button" className="btn" disabled={crusherRunning} onClick={() => actions.command({ type: 'replaceFilter', filter: id })} data-testid={`replace-${id}`}>
          {t('replace')}
        </button>
        {crusherRunning && <span className="field-help">{t('replaceBlocked')}</span>}
      </div>
    </Panel>
  );
}

export function MaintenanceView() {
  const { t, tp, tr } = useT();
  const sim = useApp((s) => s.sim);
  const cfg = useApp((s) => s.cfg);
  const m = deriveMeasurements(sim.sensors, cfg);
  const c = sim.control;
  const fanFail = isAlarmActive(sim.alarms, 'FAN_FAIL');
  const fanStatus: Status = fanFail ? 'critical' : c.proving.fan ? 'normal' : 'unverified';

  return (
    <div className="page" data-testid="view-maintenance">
      <div className="grid-3">
        <FilterCard id="prefilter" fraction={c.filterEst.pre} estimated dp={m.dpPre} ratePerHour={sim.loadRates.pre} />
        <FilterCard id="carbon" fraction={sim.plant.carbon.saturation} estimated={false} dp={m.dpCarbon} ratePerHour={sim.loadRates.carbon} />
        <FilterCard id="hepa" fraction={c.filterEst.hepa} estimated dp={m.dpHepa} ratePerHour={sim.loadRates.hepa} />
      </div>
      <p className="callout">{t('carbonNote')}</p>

      <div className="grid-2">
        <Panel title={t('fanCondition')} actions={<StatusBadge status={fanStatus} label={fanFail || !c.proving.fan ? t('notFollowing') : t('following')} />}>
          <div className="result">
            <span>{t('command')}</span>
            <span>
              <Num>{fmt(c.speedCmd * 100, 0)}</Num> <span className="result-unit">%</span>
            </span>
          </div>
          <div className="result">
            <span>{t('feedback')}</span>
            <span>
              <Num>{fmt(m.fanSpeed === null ? null : m.fanSpeed * 100, 0)}</Num> <span className="result-unit">%</span>
            </span>
          </div>
          <div className="result">
            <span>{t('trimUsed')}</span>
            <span>
              <Num>{fmt(c.trim * 100, 0)}</Num> <span className="result-unit">% ({fmt(CTRL.trimMin * 100, 0)} … +{fmt(CTRL.trimMax * 100, 0)})</span>
            </span>
          </div>
          <div className="result">
            <span>{t('runHours')}</span>
            <span>
              <Num>{fmt(sim.plant.fanRunHours, 2)}</Num> <span className="result-unit">h</span>
            </span>
          </div>
        </Panel>

        <Panel title={t('maintHistory')}>
          {sim.maintenanceLog.length === 0 ? (
            <p className="empty">{t('maintHistoryEmpty')}</p>
          ) : (
            <div className="table-wrap" style={{ maxHeight: 190 }}>
              <table data-testid="maint-log">
                <tbody>
                  {[...sim.maintenanceLog].reverse().map((entry, i) => (
                    <tr key={`${entry.t}-${i}`}>
                      <td>
                        <Num>{fmtClock(entry.t)}</Num>
                      </td>
                      <td>{tr(EQUIPMENT[entry.component].name)}</td>
                      <td dir="ltr">{entry.action}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>

      <Panel title={t('sensorAvail')}>
        <div className="table-wrap">
          <table data-testid="sensor-table">
            <thead>
              <tr>
                <th>{t('col.component')}</th>
                <th>{t('col.status')}</th>
                <th className="num">{t('readings')}</th>
                <th className="num">{t('staleSince')}</th>
              </tr>
            </thead>
            <tbody>
              {SENSOR_IDS.map((id) => {
                const reading = sim.sensors[id];
                const [unit, decimals] = SENSOR_UNITS[id];
                const shown = reading.value === null ? null : id === 'fanSpeed' ? reading.value * 100 : reading.value;
                return (
                  <tr key={id}>
                    <td>{tp(SENSOR_NAMES[id])}</td>
                    <td>
                      <StatusBadge status={signalStatus(reading)} />
                    </td>
                    <td className="num">
                      <Num>
                        {fmt(shown, decimals)} {unit}
                      </Num>
                    </td>
                    <td className="num">
                      <Num>{fmtDuration(Math.max(0, sim.t - reading.updatedAt))}</Num> {t('ago')}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title={t('diagnostics')}>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('col.status')}</th>
                <th>{t('symptom')}</th>
                <th>{t('causes')}</th>
                <th>{t('consequence')}</th>
                <th>{t('fishboneLink')}</th>
              </tr>
            </thead>
            <tbody>
              {DIAGNOSTICS.map((d) => {
                const live = d.alarms.some((code) => isAlarmActive(sim.alarms, code));
                return (
                  <tr key={d.symptom[0]}>
                    <td>
                      <StatusBadge status={live ? 'warning' : 'normal'} label={live ? t('active') : '—'} />
                    </td>
                    <td>{tp(d.symptom)}</td>
                    <td>{tp(d.causes)}</td>
                    <td>{tp(d.consequence)}</td>
                    <td dir="ltr">
                      {d.fishbone.map((id) => (
                        <div key={id}>
                          <span className="tag">{FISHBONE_BY_ID[id]?.category}</span> {FISHBONE_BY_ID[id]?.text}
                        </div>
                      ))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
