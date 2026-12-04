import type { ParamMeta, SimConfig } from '../types';

/** Fixed simulation timestep in seconds. Independent of rendering frame rate. */
export const SIM_DT_S = 0.5;
export const DEFAULT_SEED = 20261204;
export const HISTORY_SAMPLE_EVERY_STEPS = 4; // one telemetry sample every 2 s of simulated time
export const HISTORY_MAX_SAMPLES = 1800; // one hour of simulated time
export const TIMELINE_MAX = 120;
export const ALARM_HISTORY_MAX = 300;
export const MAINT_LOG_MAX = 100;

/**
 * Default engineering configuration.
 * `source`   = stated in the source design document.
 * `proposed` = stated in the source as a proposal that the source itself does not validate.
 * `assumed`  = demonstration assumption introduced for this simulator. NOT a design value.
 */
export const DEFAULT_CONFIG: SimConfig = {
  roomVolumeM3: 100,
  achTarget: 12,
  achStandby: 6,
  achBoost: 16,
  achFloor: 4,
  hoodWidthM: 0.8,
  hoodDepthM: 0.15,
  hoodVelocityTarget: 2.0,
  pressureMinPa: -12,
  pressureMaxPa: -5,
  supplyOffsetM3h: 200,
  leakCoeff: 51,
  leakExp: 0.65,
  fanRatedFlowM3h: 2800,
  fanRatedPowerKw: 2.2,
  fanShutoffPa: 1200,
  fanDesignPa: 800,
  vfdRampPctPerS: 5,
  baselineSpeedPct: 75,
  dustGenMgPerMin: 600,
  captureEffMax: 0.95,
  dustWarn: 3,
  dustCrit: 10,
  depositionPerH: 0.5,
  vocGenPerMin: 2000,
  vocWarn: 25,
  tempSupplyC: 22,
  tempAmbientC: 24,
  tempWarn: 28,
  tempCrit: 35,
  crusherHeatKw: 1.5,
  occupantHeatKw: 0.1,
  thermalMassMult: 2,
  envelopeUaKwPerK: 0.05,
  filterMaintPct: 85,
  prefilterCapG: 2000,
  hepaCapG: 3000,
  carbonCapUnits: 5e7,
  occupancyOffDelayS: 60,
  proveTimeS: 5,
  prestartTimeoutS: 45,
  purgeDurationS: 120,
  lossDelayS: 3,
  recoveryTimeS: 10,
  pressureAlarmDelayS: 15,
  staleTimeoutS: 10,
  tariffJodPerKwh: 0.12,
  emissionFactorKgPerKwh: 0,
  annualOperatingHours: 8760,
  capexBaselineJod: 4000,
  capexSmartJod: 5500,
  maintBaselineJodPerYear: 400,
  maintSmartJodPerYear: 450,
  lifecycleYears: 10,
};

const m = (
  key: keyof SimConfig,
  en: string,
  ar: string,
  unit: string,
  provenance: ParamMeta['provenance'],
  min: number,
  max: number,
  step: number,
  group: ParamMeta['group'],
  note: string,
  demo = false,
): ParamMeta => ({ key, label: { en, ar }, unit, provenance, min, max, step, group, note, demo });

export const PARAM_META: ParamMeta[] = [
  m('roomVolumeM3', 'Laboratory volume', 'حجم المختبر', 'm³', 'source', 10, 2000, 1, 'ventilation', 'Source: assumed laboratory volume V = 100 m³.', true),
  m('achTarget', 'General ventilation target', 'هدف التهوية العامة', 'ACH', 'source', 1, 30, 0.5, 'ventilation', 'Source: 12 air changes per hour for a medium-hazard laboratory.', true),
  m('achStandby', 'Standby ventilation setpoint', 'نقطة ضبط وضع الاستعداد', 'ACH', 'assumed', 1, 30, 0.5, 'ventilation', 'Assumption. The source proposes both "20 % capacity" and "stop when idle"; neither is validated. The simulator keeps reduced ventilation instead of stopping.', true),
  m('achBoost', 'Elevated-demand setpoint', 'نقطة ضبط الطلب المرتفع', 'ACH', 'assumed', 1, 40, 0.5, 'ventilation', 'Assumption: general ventilation boost used when dust, VOC or temperature exceed their demo thresholds.', true),
  m('achFloor', 'Modeled minimum ventilation floor', 'الحد الأدنى للتهوية في النموذج', 'ACH', 'assumed', 0.5, 20, 0.5, 'ventilation', 'Assumption: modeled constraint that energy optimisation and manual controls can never go below.'),
  m('hoodWidthM', 'Hood opening width', 'عرض فتحة الهود', 'm', 'source', 0.6, 1.0, 0.05, 'hood', 'Source: hood width 0.6–1.0 m. Mid-range value selected.', true),
  m('hoodDepthM', 'Hood opening depth', 'عمق فتحة الهود', 'm', 'assumed', 0.05, 1.0, 0.01, 'hood', 'Assumption: the source gives width only. Depth is required to define an opening area; 0.15 m is a demonstration value.', true),
  m('hoodVelocityTarget', 'Hood face velocity target', 'سرعة الهواء المستهدفة عند وجه الهود', 'm/s', 'source', 0.25, 5, 0.05, 'hood', 'Source: 2.0 m/s "at the hood opening". Interpreted as face velocity at the opening — not capture velocity at a distance.', true),
  m('pressureMinPa', 'Room pressure lower limit', 'الحد الأدنى لضغط الغرفة', 'Pa', 'source', -60, -1, 0.5, 'pressure', 'Source: −12 Pa (most negative end of stated range).'),
  m('pressureMaxPa', 'Room pressure upper limit', 'الحد الأعلى لضغط الغرفة', 'Pa', 'source', -60, 0, 0.5, 'pressure', 'Source: −5 Pa (least negative end of stated range).'),
  m('supplyOffsetM3h', 'Exhaust − supply airflow offset', 'فرق تدفق السحب عن التزويد', 'm³/h', 'assumed', 0, 1000, 10, 'pressure', 'Assumption: supply air tracks exhaust minus a fixed volumetric offset. The source does not size the supply system.', true),
  m('leakCoeff', 'Envelope leakage coefficient', 'معامل تسرب غلاف الغرفة', 'm³/h·Pa⁻ⁿ', 'assumed', 5, 500, 1, 'pressure', 'Assumption: Q_leak = C·|ΔP|ⁿ. Real leakage must be measured.'),
  m('leakExp', 'Leakage flow exponent n', 'أس تدفق التسرب n', '–', 'assumed', 0.5, 1, 0.01, 'pressure', 'Assumption: 0.5 = orifice-like, 1.0 = laminar cracks.'),
  m('fanRatedFlowM3h', 'Fan flow at 100 % speed (clean filters)', 'تدفق المروحة عند السرعة الكاملة', 'm³/h', 'assumed', 500, 20000, 50, 'fan', 'Assumption: no fan is selected in the source. Chosen to cover general + hood flow with margin.'),
  m('fanRatedPowerKw', 'Fan shaft power at 100 % speed', 'قدرة المروحة عند السرعة الكاملة', 'kW', 'assumed', 0.1, 50, 0.1, 'fan', 'Assumption: demonstration value, not from a fan curve.', true),
  m('fanShutoffPa', 'Fan shut-off pressure at 100 %', 'ضغط الإغلاق للمروحة', 'Pa', 'assumed', 200, 5000, 10, 'fan', 'Assumption: idealised parabolic fan curve.'),
  m('fanDesignPa', 'System pressure at rated flow (clean)', 'ضغط النظام عند التدفق الاسمي', 'Pa', 'assumed', 100, 4000, 10, 'fan', 'Assumption: the source defers static-pressure-loss calculation to detailed design.'),
  m('vfdRampPctPerS', 'VFD ramp rate', 'معدل تسارع مغير التردد', '%/s', 'assumed', 1, 50, 1, 'fan', 'Assumption: gradual ramp, as the source asks for gradual motor start.'),
  m('baselineSpeedPct', 'Constant-speed baseline fan speed', 'سرعة المروحة في النظام المرجعي', '%', 'assumed', 10, 100, 1, 'fan', 'Assumption: baseline fan runs continuously at the speed needed for full design flow (general + hood).', true),
  m('dustGenMgPerMin', 'Crusher dust generation', 'توليد الغبار من الكسارة', 'mg/min', 'assumed', 0, 20000, 10, 'contaminant', 'Assumption: no emission measurement exists in the source.', true),
  m('captureEffMax', 'Maximum hood capture efficiency', 'أقصى كفاءة التقاط للهود', '–', 'assumed', 0, 1, 0.01, 'contaminant', 'Assumption: fraction captured at or above target face velocity.'),
  m('dustWarn', 'Dust demo warning threshold', 'حد تحذير الغبار (توضيحي)', 'mg/m³', 'assumed', 0.1, 100, 0.1, 'contaminant', 'Assumption: demonstration threshold only — NOT an occupational exposure limit.', true),
  m('dustCrit', 'Dust demo critical threshold', 'حد الغبار الحرج (توضيحي)', 'mg/m³', 'assumed', 0.1, 500, 0.1, 'contaminant', 'Assumption: demonstration threshold only — NOT an occupational exposure limit.'),
  m('depositionPerH', 'Dust deposition rate', 'معدل ترسب الغبار', '1/h', 'assumed', 0, 10, 0.1, 'contaminant', 'Assumption: first-order settling loss.'),
  m('vocGenPerMin', 'Illustrative VOC generation', 'توليد المركبات المتطايرة (توضيحي)', 'idx·m³/min', 'assumed', 0, 50000, 100, 'contaminant', 'Assumption: dimensionless index. No VOC characterisation exists.'),
  m('vocWarn', 'VOC index demo warning', 'حد تحذير مؤشر المركبات المتطايرة', 'idx', 'assumed', 1, 1000, 1, 'contaminant', 'Assumption: demonstration threshold on an illustrative index.'),
  m('tempSupplyC', 'Supply air temperature', 'حرارة هواء التزويد', '°C', 'assumed', 10, 35, 0.5, 'thermal', 'Assumption.'),
  m('tempAmbientC', 'Surrounding temperature', 'حرارة المحيط', '°C', 'assumed', 0, 50, 0.5, 'thermal', 'Assumption.'),
  m('tempWarn', 'Temperature demo warning', 'حد تحذير الحرارة', '°C', 'assumed', 20, 60, 0.5, 'thermal', 'Assumption: demonstration threshold.', true),
  m('tempCrit', 'Temperature demo critical', 'حد الحرارة الحرج', '°C', 'assumed', 20, 80, 0.5, 'thermal', 'Assumption: demonstration threshold.'),
  m('crusherHeatKw', 'Crusher heat release', 'الحرارة المنبعثة من الكسارة', 'kW', 'assumed', 0, 20, 0.1, 'thermal', 'Assumption.'),
  m('occupantHeatKw', 'Heat per occupant', 'حرارة الشخص الواحد', 'kW', 'assumed', 0, 1, 0.01, 'thermal', 'Assumption.'),
  m('thermalMassMult', 'Thermal mass multiplier', 'مضاعف الكتلة الحرارية', '×', 'assumed', 1, 50, 1, 'thermal', 'Assumption: room contents store heat beyond the air volume.'),
  m('envelopeUaKwPerK', 'Envelope heat transfer UA', 'انتقال الحرارة عبر الغلاف', 'kW/K', 'assumed', 0, 2, 0.01, 'thermal', 'Assumption.'),
  m('filterMaintPct', 'Filter maintenance notification', 'إشعار صيانة الفلتر', '%', 'proposed', 50, 99, 1, 'filters', 'Source (recommendation): automatic alert when filters reach 85 % of capacity.', true),
  m('prefilterCapG', 'Pre-filter dust capacity', 'سعة الفلتر الأولي', 'g', 'assumed', 100, 50000, 100, 'filters', 'Assumption: no filter is selected in the source.'),
  m('hepaCapG', 'HEPA dust capacity', 'سعة فلتر HEPA', 'g', 'assumed', 100, 50000, 100, 'filters', 'Assumption.'),
  m('carbonCapUnits', 'Carbon adsorption capacity', 'سعة امتزاز الكربون', 'idx·m³', 'assumed', 1e5, 1e10, 1e5, 'filters', 'Assumption: illustrative adsorption budget, independent of pressure drop.'),
  m('occupancyOffDelayS', 'Unoccupied delay', 'مهلة عدم الإشغال', 's', 'assumed', 5, 3600, 5, 'control', 'Assumption: motion must be absent this long before reducing to standby.', true),
  m('proveTimeS', 'Extraction proving time', 'زمن إثبات السحب', 's', 'assumed', 1, 120, 1, 'control', 'Assumption: conditions must hold this long before the simulated start permission.'),
  m('prestartTimeoutS', 'Pre-start timeout', 'مهلة ما قبل التشغيل', 's', 'assumed', 10, 600, 5, 'control', 'Assumption: after this, an unproven start becomes a fault instead of a delay.'),
  m('purgeDurationS', 'Post-operation purge', 'تطهير ما بعد التشغيل', 's', 'assumed', 0, 3600, 10, 'control', 'Assumption.', true),
  m('lossDelayS', 'Permission-loss delay', 'مهلة فقدان الإذن', 's', 'assumed', 0.5, 60, 0.5, 'control', 'Assumption: filters short dips before removing permission.'),
  m('recoveryTimeS', 'Recovery check time', 'زمن فحص الاستعادة', 's', 'assumed', 1, 600, 1, 'control', 'Assumption.'),
  m('pressureAlarmDelayS', 'Pressure alarm delay', 'مهلة إنذار الضغط', 's', 'assumed', 1, 300, 1, 'control', 'Assumption: rides through door openings and fan ramps.'),
  m('staleTimeoutS', 'Stale-data timeout', 'مهلة البيانات القديمة', 's', 'assumed', 1, 300, 1, 'control', 'Assumption: a reading with no fresh sample for this long is not trusted.'),
  m('tariffJodPerKwh', 'Electricity tariff', 'تعرفة الكهرباء', 'JOD/kWh', 'assumed', 0, 2, 0.005, 'economics', 'Assumption: placeholder. Enter the actual tariff.', true),
  m('emissionFactorKgPerKwh', 'Grid emission factor', 'معامل انبعاث الشبكة', 'kgCO₂/kWh', 'assumed', 0, 2, 0.01, 'economics', 'User-entered. 0 = not entered, carbon estimate hidden.', true),
  m('annualOperatingHours', 'Annual operating hours', 'ساعات التشغيل السنوية', 'h/yr', 'assumed', 1, 8760, 1, 'economics', 'Assumption: hours per year the simulated duty profile is taken to repeat.', true),
  m('capexBaselineJod', 'Capital cost — constant-speed baseline', 'التكلفة الرأسمالية — النظام المرجعي', 'JOD', 'assumed', 0, 100000, 50, 'economics', 'Assumption. The source states a budget of 4,000 JOD and, elsewhere, 4,000–25,000 JOD.', true),
  m('capexSmartJod', 'Capital cost — smart system', 'التكلفة الرأسمالية — النظام الذكي', 'JOD', 'assumed', 0, 100000, 50, 'economics', 'Assumption: the source says VFD and sensing raise CAPEX "slightly" without a figure.', true),
  m('maintBaselineJodPerYear', 'Annual maintenance — baseline', 'الصيانة السنوية — المرجعي', 'JOD/yr', 'assumed', 0, 20000, 10, 'economics', 'Assumption.', true),
  m('maintSmartJodPerYear', 'Annual maintenance — smart', 'الصيانة السنوية — الذكي', 'JOD/yr', 'assumed', 0, 20000, 10, 'economics', 'Assumption.', true),
  m('lifecycleYears', 'Life-cycle period', 'فترة دورة الحياة', 'yr', 'assumed', 1, 40, 1, 'economics', 'Assumption. Undiscounted comparison.', true),
];

export const PARAM_META_BY_KEY: Record<string, ParamMeta> = Object.fromEntries(PARAM_META.map((p) => [p.key, p]));

/** Share of clean-system pressure loss at rated flow attributed to each element (assumed). */
export const RESISTANCE_SHARES = { duct: 0.44, prefilter: 0.1, carbon: 0.15, hepa: 0.31 } as const;
/** Filter resistance multiplier at 100 % loading relative to clean = 1 + K (assumed). */
export const FILTER_LOADING_K = 3;
/** Fraction of collected dust mass retained by each stage (assumed). */
export const DUST_SPLIT = { prefilter: 0.7, carbon: 0.02, hepa: 0.28 } as const;

/** Validate a single parameter against its declared range. Returns an error message or null. */
export function validateParam(key: keyof SimConfig, value: number): string | null {
  const meta = PARAM_META_BY_KEY[key];
  if (!Number.isFinite(value)) return 'Value must be a finite number';
  if (!meta) return null;
  if (value < meta.min || value > meta.max) return `Must be between ${meta.min} and ${meta.max} ${meta.unit}`;
  return null;
}

/** Cross-field checks. Returns a list of human-readable problems (empty = valid). */
export function validateConfig(cfg: SimConfig): string[] {
  const problems: string[] = [];
  for (const meta of PARAM_META) {
    const err = validateParam(meta.key, cfg[meta.key]);
    if (err) problems.push(`${meta.label.en}: ${err}`);
  }
  if (cfg.pressureMinPa >= cfg.pressureMaxPa) problems.push('Pressure lower limit must be more negative than the upper limit');
  if (cfg.achFloor > cfg.achStandby) problems.push('Standby setpoint cannot be below the modeled ventilation floor');
  if (cfg.achStandby > cfg.achTarget) problems.push('Standby setpoint cannot exceed the general ventilation target');
  if (cfg.dustWarn >= cfg.dustCrit) problems.push('Dust warning threshold must be below the critical threshold');
  if (cfg.tempWarn >= cfg.tempCrit) problems.push('Temperature warning threshold must be below the critical threshold');
  if (cfg.fanDesignPa >= cfg.fanShutoffPa) problems.push('System design pressure must be below fan shut-off pressure');
  return problems;
}
