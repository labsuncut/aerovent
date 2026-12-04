/**
 * Shared domain types for the AEROVENT educational simulator.
 * Everything here describes SIMULATED quantities — never real plant signals.
 */

/** Where a parameter value comes from. Shown next to every configurable value. */
export type Provenance = 'source' | 'proposed' | 'assumed';

/** All numeric engineering/simulation parameters. One flat object = one source of truth. */
export interface SimConfig {
  // Room and ventilation targets
  roomVolumeM3: number;
  achTarget: number;
  achStandby: number;
  achBoost: number;
  achFloor: number;
  // Local exhaust hood
  hoodWidthM: number;
  hoodDepthM: number;
  hoodVelocityTarget: number;
  // Room pressure
  pressureMinPa: number;
  pressureMaxPa: number;
  supplyOffsetM3h: number;
  leakCoeff: number;
  leakExp: number;
  // Fan / VFD
  fanRatedFlowM3h: number;
  fanRatedPowerKw: number;
  fanShutoffPa: number;
  fanDesignPa: number;
  vfdRampPctPerS: number;
  baselineSpeedPct: number;
  // Contaminants
  dustGenMgPerMin: number;
  captureEffMax: number;
  dustWarn: number;
  dustCrit: number;
  depositionPerH: number;
  vocGenPerMin: number;
  vocWarn: number;
  // Thermal
  tempSupplyC: number;
  tempAmbientC: number;
  tempWarn: number;
  tempCrit: number;
  crusherHeatKw: number;
  occupantHeatKw: number;
  thermalMassMult: number;
  envelopeUaKwPerK: number;
  // Filters
  filterMaintPct: number;
  prefilterCapG: number;
  hepaCapG: number;
  carbonCapUnits: number;
  // Control timing
  occupancyOffDelayS: number;
  proveTimeS: number;
  prestartTimeoutS: number;
  purgeDurationS: number;
  lossDelayS: number;
  recoveryTimeS: number;
  pressureAlarmDelayS: number;
  staleTimeoutS: number;
  // Economics
  tariffJodPerKwh: number;
  emissionFactorKgPerKwh: number;
  annualOperatingHours: number;
  capexBaselineJod: number;
  capexSmartJod: number;
  maintBaselineJodPerYear: number;
  maintSmartJodPerYear: number;
  lifecycleYears: number;
}

export interface ParamMeta {
  key: keyof SimConfig;
  label: { en: string; ar: string };
  unit: string;
  provenance: Provenance;
  min: number;
  max: number;
  step: number;
  group: 'ventilation' | 'hood' | 'pressure' | 'fan' | 'contaminant' | 'thermal' | 'filters' | 'control' | 'economics';
  note: string;
  /** Can be adjusted from the scenario lab while the simulation runs. */
  demo?: boolean;
}

export type SensorId =
  | 'motion'
  | 'dust'
  | 'voc'
  | 'temp'
  | 'roomDp'
  | 'flowTotal'
  | 'hoodVel'
  | 'dpPre'
  | 'dpCarbon'
  | 'dpHepa'
  | 'fanSpeed';

export type SensorFault = 'ok' | 'frozen' | 'failed';
export type SignalQuality = 'good' | 'stale' | 'bad';

export interface SensorReading {
  /** Last transmitted value; null when the transmitter gives no signal. */
  value: number | null;
  quality: SignalQuality;
  /** Simulation time (s) of the last fresh sample. */
  updatedAt: number;
}

export type OperatingState =
  | 'INIT'
  | 'STANDBY'
  | 'OCCUPIED'
  | 'PRESTART'
  | 'ACTIVE'
  | 'ELEVATED'
  | 'PURGE'
  | 'MAINT_REQUIRED'
  | 'FAULT'
  | 'EMERGENCY'
  | 'RECOVERY';

/** Display status vocabulary used across the HMI. */
export type Status = 'normal' | 'warning' | 'critical' | 'offline' | 'unverified';

export type Severity = 'warning' | 'critical';

export type AlarmCode =
  | 'FAN_FAIL'
  | 'AIRFLOW_LOW'
  | 'AIRFLOW_DEV'
  | 'HOOD_VEL_LOW'
  | 'EXTRACTION_NOT_PROVEN'
  | 'PRESSURE_DEV'
  | 'PRESSURE_CRIT'
  | 'DUST_HIGH'
  | 'DUST_CRIT'
  | 'VOC_HIGH'
  | 'TEMP_HIGH'
  | 'TEMP_CRIT'
  | 'FILTER_PRE_MAINT'
  | 'FILTER_HEPA_MAINT'
  | 'CARBON_SAT'
  | 'FILTER_BLOCKED'
  | 'SENSOR_MOTION'
  | 'SENSOR_DUST'
  | 'SENSOR_VOC'
  | 'SENSOR_TEMP'
  | 'SENSOR_ROOMDP'
  | 'SENSOR_FLOW'
  | 'SENSOR_HOODVEL'
  | 'SENSOR_FILTERDP'
  | 'SENSOR_FANSPEED'
  | 'EMERGENCY'
  | 'INIT_FAILED'
  | 'RECOVERY_FAILED';

export type EquipmentId =
  | 'room'
  | 'crusher'
  | 'hood'
  | 'supply'
  | 'generalExhaust'
  | 'duct'
  | 'prefilter'
  | 'carbon'
  | 'hepa'
  | 'fan'
  | 'vfd'
  | 'panel'
  | 'sensMotion'
  | 'sensDust'
  | 'sensTemp'
  | 'sensRoomDp'
  | 'sensFlow'
  | 'sensFilterDp'
  | 'stack';

export interface AlarmDef {
  code: AlarmCode;
  severity: Severity;
  component: EquipmentId;
  /** Latching alarms stay active until cause cleared + acknowledged + reset. */
  latching: boolean;
}

export interface AlarmRecord {
  id: string;
  code: AlarmCode;
  severity: Severity;
  component: EquipmentId;
  raisedAt: number;
  status: 'active' | 'cleared';
  /** True while the triggering condition is still present. */
  conditionActive: boolean;
  acknowledged: boolean;
  acknowledgedAt: number | null;
  clearedAt: number | null;
  /** How many times the condition re-triggered into this record (flood suppression). */
  occurrences: number;
}

export interface AlarmState {
  records: AlarmRecord[];
  nextSeq: number;
}

export interface Reason {
  code: string;
  params?: Record<string, string | number>;
}

export interface Transition {
  t: number;
  from: OperatingState;
  to: OperatingState;
  reason: Reason;
}

export interface ProvingStatus {
  hood: boolean;
  flow: boolean;
  pressure: boolean;
  fan: boolean;
}

export interface ControlState {
  mode: OperatingState;
  modeSince: number;
  reason: Reason;
  /** Simulated crusher-start permission (extraction proven). */
  permit: boolean;
  crusherRunning: boolean;
  /** Set on fault/emergency; operator must release the start request before a new start. */
  startLockout: boolean;
  /** Commanded fan speed, 0..1 (what the controller asks the VFD for). */
  speedCmd: number;
  /** Speed the controller expects after the VFD ramp — used to tell ramping from failure. */
  expectedSpeed: number;
  trim: number;
  genSetpointM3h: number;
  levDamperCmd: number;
  timers: Record<string, number>;
  lastMotionAt: number;
  occupied: boolean;
  demandElevated: boolean;
  purgeUntil: number;
  filterEst: { pre: number | null; hepa: number | null };
  pendingPulses: AlarmCode[];
  /** A manual demo request was below the modeled minimum and has been overridden. */
  manualClamped: boolean;
  proving: ProvingStatus;
}

export interface FilterState {
  /** Particulate loading fraction 0..1. */
  loading: number;
}

export interface PlantState {
  fanSpeed: number;
  levDamper: number;
  qTotalM3h: number;
  qGeneralM3h: number;
  qLevM3h: number;
  qSupplyM3h: number;
  roomDpPa: number;
  hoodVelocity: number;
  captureEff: number;
  dustMgM3: number;
  vocIdx: number;
  tempC: number;
  prefilter: FilterState;
  hepa: FilterState;
  carbon: FilterState & { saturation: number };
  dpPre: number;
  dpCarbon: number;
  dpHepa: number;
  powerKw: number;
  fanRunHours: number;
}

/** Disturbances + operator requests. Scenarios only ever change these. */
export interface SimInputs {
  occupants: number;
  crusherRequest: boolean;
  dustGenMultiplier: number;
  extraHeatKw: number;
  filterLoadAccel: number;
  ductObstruction: number;
  supplyBiasM3h: number;
  doorOpen: boolean;
  fanFault: boolean;
  emergency: boolean;
  manualMinSpeedPct: number;
  noiseEnabled: boolean;
  sensorFaults: Record<SensorId, SensorFault>;
}

export interface TelemetrySample {
  t: number;
  mode: OperatingState;
  qGeneral: number | null;
  qLev: number | null;
  qTotal: number | null;
  ach: number | null;
  roomDp: number | null;
  hoodVel: number | null;
  speedCmd: number;
  speedFb: number | null;
  dust: number | null;
  voc: number | null;
  temp: number | null;
  powerKw: number;
  baselinePowerKw: number;
  energyKwh: number;
  baselineKwh: number;
  loadPre: number;
  loadHepa: number;
}

export interface MaintenanceEntry {
  t: number;
  component: EquipmentId;
  action: string;
}

export interface ScenarioNote {
  t: number;
  note: { en: string; ar: string };
}

export interface EnergyState {
  smartKwh: number;
  baselineKwh: number;
  baselinePowerKw: number;
  /** Simulated seconds during which general airflow was below 85 % of its setpoint. */
  unmetSeconds: number;
}

export interface SimState {
  t: number;
  step: number;
  seed: number;
  inputs: SimInputs;
  plant: PlantState;
  sensors: Record<SensorId, SensorReading>;
  control: ControlState;
  alarms: AlarmState;
  energy: EnergyState;
  history: TelemetrySample[];
  timeline: Transition[];
  maintenanceLog: MaintenanceEntry[];
  scenario: { id: string; cursor: number; notes: ScenarioNote[] };
  /** Smoothed loading rates (fraction per hour) for the remaining-life model estimate. */
  loadRates: { pre: number; hepa: number; carbon: number };
}

export type OperatorCommand =
  | { type: 'ack'; id: string }
  | { type: 'ackAll' }
  | { type: 'reset' }
  | { type: 'replaceFilter'; filter: 'prefilter' | 'carbon' | 'hepa' }
  | { type: 'preloadFilters'; fraction: number }
  | { type: 'log'; component: EquipmentId; action: string };

export interface ScenarioEvent {
  t: number;
  set?: Partial<Omit<SimInputs, 'sensorFaults'>>;
  sensorFault?: Partial<Record<SensorId, SensorFault>>;
  command?: OperatorCommand;
  note: { en: string; ar: string };
}

export interface Scenario {
  id: string;
  index: number;
  name: { en: string; ar: string };
  summary: { en: string; ar: string };
  expect: { en: string; ar: string };
  events: ScenarioEvent[];
}
