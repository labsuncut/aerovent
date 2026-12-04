import { isAlarmActive } from '../../engineering/alarms';
import { designAirflows } from '../../engineering/airflow';
import { classifyAgainstSetpoint, classifyHigh, classifyPressure, deriveMeasurements, signalStatus, type Measurements } from '../../engineering/measurements';
import type { Bilingual } from '../../localization/i18n';
import type { AlarmCode, EquipmentId, SensorId, SimConfig, SimState, Status } from '../../types';

export interface EquipmentInfo {
  id: EquipmentId;
  name: Bilingual;
  fn: Bilingual;
  note: Bilingual;
}

const b = (en: string, ar: string): Bilingual => ({ en, ar });

export const EQUIPMENT: Record<EquipmentId, EquipmentInfo> = {
  room: {
    id: 'room',
    name: b('Laboratory space', 'حيّز المختبر'),
    fn: b('Working volume kept at negative pressure so air leaks inward, not outward.', 'حجم العمل المحفوظ تحت ضغط سالب ليتسرب الهواء للداخل لا للخارج.'),
    note: b('Source volume is 100 m³. The 8 × 5 × 2.5 m shape drawn here is an assumption — the source gives no room dimensions.', 'الحجم في المستند 100 م³. الشكل المرسوم 8×5×2.5 م افتراض — المستند لا يعطي أبعاد الغرفة.'),
  },
  crusher: {
    id: 'crusher',
    name: b('Oil shale crusher', 'كسارة الصخر الزيتي'),
    fn: b('Sample preparation. The dominant dust source in the laboratory.', 'تحضير العينات. المصدر الرئيسي للغبار في المختبر.'),
    note: b('In the simulator the crusher only runs while the controller grants a simulated start permission. Dust and VOC generation rates are assumptions.', 'في المحاكي تعمل الكسارة فقط عند منح المتحكم إذن تشغيل محاكى. معدلات توليد الغبار والمركبات المتطايرة افتراضات.'),
  },
  hood: {
    id: 'hood',
    name: b('Local exhaust hood (LEV)', 'هود السحب الموضعي'),
    fn: b('Captures dust at the source before it reaches the operator breathing zone.', 'يلتقط الغبار عند المصدر قبل وصوله منطقة تنفس المشغّل.'),
    note: b('Q_hood = face velocity × opening area × 3600. The source gives width (0.6–1.0 m) and 2.0 m/s only; opening depth is an assumption. Face velocity at the opening is not capture velocity at a distance from it.', 'تدفق الهود = سرعة الوجه × مساحة الفتحة × 3600. المستند يعطي العرض (0.6–1.0 م) و2.0 م/ث فقط؛ عمق الفتحة افتراض. سرعة الوجه عند الفتحة ليست سرعة الالتقاط على مسافة منها.'),
  },
  supply: {
    id: 'supply',
    name: b('Fresh-air supply grilles', 'فتحات تزويد الهواء النقي'),
    fn: b('Replace extracted air from above, away from the contaminant source.', 'تعوّض الهواء المسحوب من الأعلى بعيداً عن مصدر التلوث.'),
    note: b('Supply is modeled as tracking exhaust minus a fixed offset. That offset, pulled in through leakage, is what makes the room negative.', 'يُنمذج التزويد كتابع للسحب ناقص فرق ثابت. هذا الفرق، المسحوب عبر التسرب، هو ما يجعل الغرفة سالبة الضغط.'),
  },
  generalExhaust: {
    id: 'generalExhaust',
    name: b('General exhaust grilles', 'فتحات السحب العام'),
    fn: b('Dilution ventilation for the whole room: 12 air changes per hour in the source design.', 'تهوية تخفيف لكامل الغرفة: 12 تبديلة/ساعة في تصميم المستند.'),
    note: b('Q = V × ACH = 100 × 12 = 1,200 m³/h. Measured here as total exhaust minus hood branch, so the two are never counted twice.', 'Q = V × ACH = 100 × 12 = 1200 م³/س. يُقاس هنا كإجمالي السحب ناقص فرع الهود فلا يُحتسبان مرتين.'),
  },
  duct: {
    id: 'duct',
    name: b('Exhaust ductwork', 'قنوات السحب'),
    fn: b('Carries contaminated air from the hood and room grilles to the filter bank.', 'تنقل الهواء الملوث من الهود وفتحات الغرفة إلى مجموعة الفلاتر.'),
    note: b('Source: stainless steel or epoxy-coated, modular. Routing and static-pressure loss are deferred to detailed design in the source; resistance here is assumed.', 'المستند: فولاذ مقاوم للصدأ أو مطلي بالإيبوكسي، معياري. المسارات وفقد الضغط مؤجلة للتصميم التفصيلي؛ المقاومة هنا مفترضة.'),
  },
  prefilter: {
    id: 'prefilter',
    name: b('Stage 1 — Pre-filter', 'المرحلة 1 — الفلتر الأولي'),
    fn: b('Removes coarse dust and protects the downstream stages.', 'يزيل الغبار الخشن ويحمي المراحل التالية.'),
    note: b('Loading is estimated from pressure drop and measured flow. The 85 % notification is a recommendation in the source.', 'يُقدَّر التحميل من فرق الضغط والتدفق المقاس. إشعار 85% توصية في المستند.'),
  },
  carbon: {
    id: 'carbon',
    name: b('Stage 2 — Activated carbon', 'المرحلة 2 — الكربون النشط'),
    fn: b('Adsorbs volatile organic compounds.', 'يمتز المركبات العضوية المتطايرة.'),
    note: b('Remaining adsorption capacity cannot be read from pressure drop. It is tracked here as a separate model estimate from illustrative VOC exposure.', 'لا يمكن قراءة سعة الامتزاز المتبقية من فرق الضغط. تُتتبع هنا كتقدير نموذجي مستقل من تعرض توضيحي للمركبات المتطايرة.'),
  },
  hepa: {
    id: 'hepa',
    name: b('Stage 3 — HEPA filter', 'المرحلة 3 — فلتر HEPA'),
    fn: b('Final fine-particle stage before discharge.', 'المرحلة النهائية للجسيمات الدقيقة قبل الطرد.'),
    note: b('The source quotes 99.97 % capture. That is a filter-class figure, not a measured result of this design; discharge quality is not simulated.', 'يذكر المستند التقاط 99.97%. هذا رقم فئة الفلتر لا نتيجة مقاسة لهذا التصميم؛ جودة الطرد غير محاكاة.'),
  },
  fan: {
    id: 'fan',
    name: b('Exhaust fan', 'مروحة السحب'),
    fn: b('Moves the combined general and hood airflow through ducts and filters.', 'تحرّك مجموع تدفق السحب العام والهود عبر القنوات والفلاتر.'),
    note: b('No fan is selected in the source. An idealised parabolic curve stands in for a real fan curve. The source calls for ATEX-rated equipment; that is a selection requirement, not something this simulator verifies.', 'لم تُختر مروحة في المستند. يُستخدم منحنى قطعي مثالي بدل منحنى مروحة حقيقي. يطلب المستند معدات بتصنيف ATEX؛ هذا متطلب اختيار لا يتحقق منه المحاكي.'),
  },
  vfd: {
    id: 'vfd',
    name: b('Variable frequency drive', 'مغير التردد'),
    fn: b('Sets fan speed from the controller command and reports speed feedback.', 'يضبط سرعة المروحة من أمر المتحكم ويعيد السرعة الراجعة.'),
    note: b('Commanded and measured speed are tracked separately. A fan that does not follow its command is a fault; a fan that is still ramping is not.', 'تُتتبع السرعة المأمور بها والمقاسة منفصلتين. المروحة التي لا تتبع أمرها عطل؛ والتي ما زالت تتسارع ليست كذلك.'),
  },
  panel: {
    id: 'panel',
    name: b('Central control panel / HMI', 'لوحة التحكم المركزية'),
    fn: b('Runs the control logic, alarms and operator interface.', 'تشغّل منطق التحكم والإنذارات وواجهة المشغّل.'),
    note: b('Simulated controller only. It issues no commands to real equipment and is not a certified safety controller.', 'متحكم محاكى فقط. لا يصدر أوامر لمعدات حقيقية وليس متحكم سلامة معتمداً.'),
  },
  sensMotion: {
    id: 'sensMotion',
    name: b('Motion sensor', 'حساس الحركة'),
    fn: b('Detects occupancy for demand-responsive ventilation.', 'يرصد الإشغال للتهوية حسب الطلب.'),
    note: b('No motion never means "safe to stop". An invalid signal is treated as occupied.', 'غياب الحركة لا يعني «آمن للإيقاف» أبداً. الإشارة غير الصالحة تُعامل كإشغال.'),
  },
  sensDust: {
    id: 'sensDust',
    name: b('Dust / VOC sensor', 'حساس الغبار / المركبات المتطايرة'),
    fn: b('Monitors room air quality.', 'يراقب جودة هواء الغرفة.'),
    note: b('Thresholds are demonstration values, not occupational exposure limits. The VOC value is a dimensionless illustrative index.', 'الحدود قيم توضيحية وليست حدود تعرض مهني. قيمة المركبات المتطايرة مؤشر توضيحي بلا أبعاد.'),
  },
  sensTemp: {
    id: 'sensTemp',
    name: b('Temperature sensor', 'حساس الحرارة'),
    fn: b('Room air temperature for the climate-reading step of the control logic.', 'حرارة هواء الغرفة لخطوة قراءة المناخ في منطق التحكم.'),
    note: b('Single-zone lumped thermal model with assumed heat loads.', 'نموذج حراري مجمّع لمنطقة واحدة بأحمال حرارية مفترضة.'),
  },
  sensRoomDp: {
    id: 'sensRoomDp',
    name: b('Room differential pressure sensor', 'حساس فرق ضغط الغرفة'),
    fn: b('Verifies the room is held negative relative to its surroundings.', 'يتحقق من بقاء الغرفة سالبة الضغط نسبة لمحيطها.'),
    note: b('Source target: −12 to −5 Pa. If this reading is invalid, containment is unverified and start permission is removed.', 'هدف المستند: −12 إلى −5 باسكال. إذا كانت القراءة غير صالحة فالاحتواء غير مُتحقق ويُسحب إذن التشغيل.'),
  },
  sensFlow: {
    id: 'sensFlow',
    name: b('Duct airflow station', 'محطة قياس تدفق القناة'),
    fn: b('Measures total exhaust airflow for closed-loop fan control.', 'تقيس إجمالي تدفق السحب للتحكم بالمروحة بحلقة مغلقة.'),
    note: b('General airflow is derived as total minus hood branch.', 'يُشتق التدفق العام كإجمالي ناقص فرع الهود.'),
  },
  sensFilterDp: {
    id: 'sensFilterDp',
    name: b('Filter differential pressure sensors', 'حساسات فرق ضغط الفلاتر'),
    fn: b('Measure pressure drop across each filter stage.', 'تقيس فرق الضغط عبر كل مرحلة فلترة.'),
    note: b('Pressure drop depends on airflow as well as loading, so loading is only estimated when flow is high enough to be meaningful.', 'فرق الضغط يعتمد على التدفق كما على التحميل، لذا يُقدَّر التحميل فقط حين يكون التدفق كافياً.'),
  },
  stack: {
    id: 'stack',
    name: b('Exhaust discharge', 'مخرج الطرد'),
    fn: b('Releases filtered air outside the building.', 'يطرد الهواء المفلتر خارج المبنى.'),
    note: b('Discharge quality and emission compliance are not modeled.', 'جودة الطرد والامتثال للانبعاثات غير منمذجين.'),
  },
};

export interface EquipmentReading {
  label: Bilingual;
  value: number | null;
  decimals: number;
  unit: string;
  status: Status;
  text?: Bilingual;
}

export interface EquipmentLive {
  status: Status;
  readings: EquipmentReading[];
  maintenance: Bilingual;
}

const worst = (...statuses: Status[]): Status => {
  const order: Status[] = ['normal', 'unverified', 'warning', 'offline', 'critical'];
  return statuses.reduce<Status>((acc, s) => (order.indexOf(s) > order.indexOf(acc) ? s : acc), 'normal');
};

const alarmStatus = (sim: SimState, critical: AlarmCode[], warning: AlarmCode[] = []): Status => {
  if (critical.some((c) => isAlarmActive(sim.alarms, c))) return 'critical';
  if (warning.some((c) => isAlarmActive(sim.alarms, c))) return 'warning';
  return 'normal';
};

const sens = (sim: SimState, id: SensorId): Status => signalStatus(sim.sensors[id]);

const loadStatus = (loading: number | null, cfg: SimConfig): Status => (loading === null ? 'unverified' : loading >= 0.97 ? 'critical' : loading * 100 >= cfg.filterMaintPct ? 'warning' : 'normal');

/** True while the fan is still ramping to a new setpoint or conditions are being proven. */
export function isRamping(control: SimState['control']): boolean {
  return Math.abs(control.expectedSpeed - control.speedCmd) > 0.03 || control.mode === 'PRESTART' || control.mode === 'INIT';
}

/** During a ramp a low value means "not yet proven", not a fault. Active alarms still show as such. */
export const softenWhileRamping = (status: Status, ramping: boolean): Status => (ramping && (status === 'warning' || status === 'critical') ? 'unverified' : status);

const NONE = b('No maintenance action indicated.', 'لا إجراء صيانة مطلوب.');

/** Live status, readings and maintenance condition for one piece of equipment — all from the same sim state. */
export function equipmentLive(id: EquipmentId, sim: SimState, cfg: SimConfig, m: Measurements = deriveMeasurements(sim.sensors, cfg)): EquipmentLive {
  const c = sim.control;
  const design = designAirflows(cfg);
  const soft = (status: Status): Status => softenWhileRamping(status, isRamping(c));
  const r = (label: Bilingual, value: number | null, decimals: number, unit: string, status: Status = value === null ? 'unverified' : 'normal'): EquipmentReading => ({ label, value, decimals, unit, status });
  switch (id) {
    case 'room': {
      const p = soft(classifyPressure(m.roomDp, cfg.pressureMinPa, cfg.pressureMaxPa));
      return {
        status: worst(p, sens(sim, 'roomDp'), alarmStatus(sim, ['PRESSURE_CRIT'], ['PRESSURE_DEV'])),
        readings: [
          r(b('Room ΔP', 'فرق ضغط الغرفة'), m.roomDp, 1, 'Pa', p),
          r(b('Air changes', 'تبديلات الهواء'), m.ach, 1, 'ACH', soft(classifyAgainstSetpoint(m.qGeneral, c.genSetpointM3h))),
          r(b('Temperature', 'الحرارة'), m.temp, 1, '°C', classifyHigh(m.temp, cfg.tempWarn, cfg.tempCrit)),
          r(b('People present (simulated truth)', 'الأشخاص الموجودون (حقيقة المحاكاة)'), sim.inputs.occupants, 0, ''),
        ],
        maintenance: NONE,
      };
    }
    case 'crusher':
      return {
        status: c.crusherRunning ? 'normal' : sim.inputs.crusherRequest && !c.permit ? 'unverified' : 'normal',
        readings: [
          { label: b('State', 'الحالة'), value: null, decimals: 0, unit: '', status: 'normal', text: c.crusherRunning ? b('Running', 'تعمل') : sim.inputs.crusherRequest ? b('Requested — permission withheld', 'مطلوبة — الإذن محجوب') : b('Stopped', 'متوقفة') },
          r(b('Dust generation (assumed)', 'توليد الغبار (مفترض)'), c.crusherRunning ? cfg.dustGenMgPerMin * sim.inputs.dustGenMultiplier : 0, 0, 'mg/min'),
          r(b('Captured at hood (model)', 'الملتقط عند الهود (نموذج)'), c.crusherRunning ? sim.plant.captureEff * 100 : null, 0, '%', 'normal'),
        ],
        maintenance: NONE,
      };
    case 'hood': {
      const st: Status = c.levDamperCmd > 0.5 ? soft(classifyAgainstSetpoint(m.hoodVel, cfg.hoodVelocityTarget)) : m.hoodVel === null ? 'unverified' : 'normal';
      return {
        status: worst(st, sens(sim, 'hoodVel'), alarmStatus(sim, ['HOOD_VEL_LOW', 'EXTRACTION_NOT_PROVEN'])),
        readings: [
          r(b('Face velocity', 'سرعة الوجه'), m.hoodVel, 2, 'm/s', st),
          r(b('Hood airflow', 'تدفق الهود'), m.qLev, 0, 'm³/h'),
          r(b('Design hood airflow', 'تدفق الهود التصميمي'), design.hood, 0, 'm³/h'),
          r(b('Opening area (width × assumed depth)', 'مساحة الفتحة (العرض × العمق المفترض)'), design.hoodArea, 3, 'm²'),
          r(b('Branch damper', 'خانق الفرع'), sim.plant.levDamper * 100, 0, '%'),
        ],
        maintenance: NONE,
      };
    }
    case 'supply':
      return {
        status: alarmStatus(sim, ['PRESSURE_CRIT'], ['PRESSURE_DEV']),
        readings: [r(b('Supply airflow (model)', 'تدفق التزويد (نموذج)'), sim.plant.qSupplyM3h, 0, 'm³/h'), r(b('Exhaust − supply offset', 'فرق السحب عن التزويد'), sim.plant.qTotalM3h - sim.plant.qSupplyM3h, 0, 'm³/h')],
        maintenance: NONE,
      };
    case 'generalExhaust': {
      const st = soft(classifyAgainstSetpoint(m.qGeneral, c.genSetpointM3h));
      return {
        status: worst(st, alarmStatus(sim, ['AIRFLOW_LOW'], ['AIRFLOW_DEV'])),
        readings: [r(b('General airflow', 'التدفق العام'), m.qGeneral, 0, 'm³/h', st), r(b('Setpoint', 'نقطة الضبط'), c.genSetpointM3h, 0, 'm³/h'), r(b('Actual ACH', 'التبديلات الفعلية'), m.ach, 1, 'ACH', st)],
        maintenance: NONE,
      };
    }
    case 'duct':
      return {
        status: sim.inputs.ductObstruction > 0.5 ? 'critical' : sim.inputs.ductObstruction > 0.05 ? 'warning' : 'normal',
        readings: [r(b('Total exhaust airflow', 'إجمالي تدفق السحب'), m.qTotal, 0, 'm³/h'), r(b('Obstruction (scenario input)', 'الانسداد (مدخل السيناريو)'), sim.inputs.ductObstruction * 100, 0, '%')],
        maintenance: sim.inputs.ductObstruction > 0.05 ? b('Inspect and clean ductwork.', 'افحص ونظّف القنوات.') : NONE,
      };
    case 'prefilter':
    case 'hepa': {
      const est = id === 'prefilter' ? c.filterEst.pre : c.filterEst.hepa;
      const dp = id === 'prefilter' ? m.dpPre : m.dpHepa;
      const st = loadStatus(est, cfg);
      return {
        status: worst(st, dp === null ? 'unverified' : 'normal'),
        readings: [r(b('Loading (estimated from ΔP)', 'التحميل (مقدّر من فرق الضغط)'), est === null ? null : est * 100, 0, '%', st), r(b('ΔP across element', 'فرق الضغط عبر العنصر'), dp, 0, 'Pa')],
        maintenance: st === 'critical' ? b('Blocked — replace before operating.', 'مسدود — استبدل قبل التشغيل.') : st === 'warning' ? b('Maintenance threshold reached — schedule replacement.', 'بلغ حد الصيانة — جدوِل الاستبدال.') : NONE,
      };
    }
    case 'carbon': {
      const sat = sim.plant.carbon.saturation;
      const st: Status = sat * 100 >= cfg.filterMaintPct ? 'warning' : 'normal';
      return {
        status: st,
        readings: [r(b('Adsorption capacity used (model estimate)', 'سعة الامتزاز المستهلكة (تقدير نموذجي)'), sat * 100, 0, '%', st), r(b('ΔP across bed', 'فرق الضغط عبر السرير'), m.dpCarbon, 0, 'Pa')],
        maintenance: st === 'warning' ? b('Model estimate indicates the carbon bed is nearing saturation — verify and replace.', 'يشير التقدير النموذجي إلى اقتراب تشبع سرير الكربون — تحقق واستبدل.') : NONE,
      };
    }
    case 'fan':
    case 'vfd': {
      const st = worst(alarmStatus(sim, ['FAN_FAIL', 'SENSOR_FANSPEED']), sens(sim, 'fanSpeed'));
      return {
        status: st,
        readings: [
          r(b('Speed command', 'أمر السرعة'), c.speedCmd * 100, 0, '%'),
          r(b('Speed feedback', 'السرعة الراجعة'), m.fanSpeed === null ? null : m.fanSpeed * 100, 0, '%', st === 'critical' ? 'critical' : m.fanSpeed === null ? 'unverified' : 'normal'),
          r(b('Power (affinity model)', 'القدرة (نموذج التشابه)'), sim.plant.powerKw, 2, 'kW'),
          r(b('Run hours (simulated)', 'ساعات التشغيل (محاكاة)'), sim.plant.fanRunHours, 2, 'h'),
        ],
        maintenance: st === 'critical' ? b('Fan not following command — inspect drive, motor and belt/coupling.', 'المروحة لا تتبع الأمر — افحص المحرك ومغير التردد ووصلة النقل.') : NONE,
      };
    }
    case 'panel':
      return {
        status: sim.control.mode === 'EMERGENCY' || sim.control.mode === 'FAULT' ? 'critical' : sim.control.mode === 'MAINT_REQUIRED' ? 'warning' : 'normal',
        readings: [r(b('Active alarms', 'الإنذارات الفعّالة'), sim.alarms.records.filter((a) => a.status === 'active').length, 0, ''), r(b('General airflow setpoint', 'نقطة ضبط التدفق العام'), c.genSetpointM3h, 0, 'm³/h')],
        maintenance: NONE,
      };
    case 'sensMotion':
      return {
        status: sens(sim, 'motion'),
        readings: [{ label: b('Reading', 'القراءة'), value: null, decimals: 0, unit: '', status: sens(sim, 'motion'), text: m.motion === null ? b('No trusted signal — occupancy assumed', 'لا إشارة موثوقة — يُفترض الإشغال') : m.motion ? b('Motion detected', 'رُصدت حركة') : b('No motion', 'لا حركة') }],
        maintenance: m.motion === null ? b('Check sensor, wiring and lens contamination.', 'افحص الحساس والتوصيل وتلوث العدسة.') : NONE,
      };
    case 'sensDust': {
      const st = classifyHigh(m.dust, cfg.dustWarn, cfg.dustCrit);
      return {
        status: worst(st, sens(sim, 'dust'), sens(sim, 'voc')),
        readings: [r(b('Dust', 'الغبار'), m.dust, 2, 'mg/m³', st), r(b('VOC index (illustrative)', 'مؤشر المركبات المتطايرة (توضيحي)'), m.voc, 1, 'idx', classifyHigh(m.voc, cfg.vocWarn, cfg.vocWarn * 4))],
        maintenance: m.dust === null ? b('Check sensor: dust fouling is a listed failure cause.', 'افحص الحساس: اتساخه بالغبار سبب فشل مدرج.') : NONE,
      };
    }
    case 'sensTemp': {
      const st = classifyHigh(m.temp, cfg.tempWarn, cfg.tempCrit);
      return { status: worst(st, sens(sim, 'temp')), readings: [r(b('Temperature', 'الحرارة'), m.temp, 1, '°C', st)], maintenance: NONE };
    }
    case 'sensRoomDp': {
      const st = soft(classifyPressure(m.roomDp, cfg.pressureMinPa, cfg.pressureMaxPa));
      return {
        status: worst(st, sens(sim, 'roomDp')),
        readings: [r(b('Room ΔP', 'فرق ضغط الغرفة'), m.roomDp, 1, 'Pa', st), r(b('Last fresh sample age', 'عمر آخر عيّنة حديثة'), sim.t - sim.sensors.roomDp.updatedAt, 1, 's', sens(sim, 'roomDp'))],
        maintenance: m.roomDp === null ? b('Check transmitter and sensing tubes.', 'افحص المرسل وأنابيب القياس.') : NONE,
      };
    }
    case 'sensFlow':
      return { status: sens(sim, 'flowTotal'), readings: [r(b('Total exhaust airflow', 'إجمالي تدفق السحب'), m.qTotal, 0, 'm³/h')], maintenance: NONE };
    case 'sensFilterDp':
      return {
        status: worst(sens(sim, 'dpPre'), sens(sim, 'dpCarbon'), sens(sim, 'dpHepa')),
        readings: [r(b('Pre-filter ΔP', 'فرق ضغط الفلتر الأولي'), m.dpPre, 0, 'Pa'), r(b('Carbon ΔP', 'فرق ضغط الكربون'), m.dpCarbon, 0, 'Pa'), r(b('HEPA ΔP', 'فرق ضغط HEPA'), m.dpHepa, 0, 'Pa')],
        maintenance: NONE,
      };
    case 'stack':
      return { status: 'normal', readings: [r(b('Discharge airflow', 'تدفق الطرد'), m.qTotal, 0, 'm³/h')], maintenance: NONE };
  }
}
