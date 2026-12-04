/**
 * Engineering registers: what the source document says, what this simulator assumes,
 * what is missing, and where the source contradicts itself.
 *
 * These are reference texts, kept in English so they stay traceable to the analysis.
 * Nothing here is a measurement, a certification or an approved design value.
 */

export type RegisterKind = 'explicit' | 'assumption' | 'missing' | 'improvement' | 'discrepancy';

export const KIND_LABEL: Record<RegisterKind, string> = {
  explicit: 'Source requirement',
  assumption: 'Simulation assumption',
  missing: 'Missing information',
  improvement: 'Proposed improvement',
  discrepancy: 'Source discrepancy',
};

/* ------------------------------------------------------------------ */
/* Requirements traceability                                           */
/* ------------------------------------------------------------------ */

export interface TraceRow {
  id: string;
  requirement: string;
  /** Where it comes from in the source material. */
  source: string;
  kind: RegisterKind;
  /** Where the simulator implements or represents it. */
  implementedIn: string;
  /** How it is checked: automated test, scenario, or not verifiable in a simulator. */
  verification: string;
}

export const TRACEABILITY: TraceRow[] = [
  { id: 'R-01', requirement: 'Laboratory volume 100 m³', source: 'Design calculations', kind: 'explicit', implementedIn: 'Config roomVolumeM3; airflow calculator', verification: 'Unit test: Q = V × ACH' },
  { id: 'R-02', requirement: 'General ventilation 12 ACH → 1,200 m³/h', source: 'Design calculations', kind: 'explicit', implementedIn: 'airflow.requiredGeneralAirflow; controller general setpoint', verification: 'Unit test: 100 m³ × 12 ACH = 1,200 m³/h' },
  { id: 'R-03', requirement: 'Local exhaust hood above the crusher, width 0.6–1.0 m', source: 'System description', kind: 'explicit', implementedIn: 'Config hoodWidthM (limited to 0.6–1.0 m); digital twin hood', verification: 'Parameter validation test; UI validation test' },
  { id: 'R-04', requirement: 'Air velocity 2.0 m/s at the hood opening', source: 'Design calculations', kind: 'explicit', implementedIn: 'Config hoodVelocityTarget; hood proving in controller', verification: 'Unit test: hood airflow from area; scenario 3' },
  { id: 'R-05', requirement: 'Room pressure −12 to −5 Pa relative to adjacent space', source: 'Design calculations', kind: 'explicit', implementedIn: 'pressure.ts; pressure alarms; KPI target band', verification: 'Unit tests on range classification; scenario 9' },
  { id: 'R-06', requirement: 'Variable-speed fan (VFD) responding to demand', source: 'System description', kind: 'explicit', implementedIn: 'Controller speed command; VFD ramp; commanded vs measured speed', verification: 'Scenario 1–3; unit test on ramp and fan-fail detection' },
  { id: 'R-07', requirement: 'Three-stage filtration: pre-filter, activated carbon, HEPA', source: 'System description', kind: 'explicit', implementedIn: 'Plant filter models; maintenance view', verification: 'Unit tests on loading and resistance; scenario 6' },
  { id: 'R-08', requirement: 'Monitoring of motion, temperature, dust and differential pressure', source: 'System description', kind: 'explicit', implementedIn: 'sensors.ts; measurements.ts; dashboard KPIs', verification: 'Unit tests on sensor validity; scenarios 11–12' },
  { id: 'R-09', requirement: 'Maintenance notification at 85 % filter loading', source: 'Recommendations', kind: 'explicit', implementedIn: 'Config filterMaintPct; MAINT_REQUIRED state; filter alarms', verification: 'Unit test at 84 % / 85 %; scenario 7' },
  { id: 'R-10', requirement: 'Corrosion-resistant duct material', source: 'System description', kind: 'explicit', implementedIn: 'Equipment specification table (descriptive only)', verification: 'Not verifiable in a simulator' },
  { id: 'R-11', requirement: 'Modular design allowing expansion', source: 'System description', kind: 'explicit', implementedIn: 'Layered code architecture; configurable parameters', verification: 'Not verifiable in a simulator' },
  { id: 'R-12', requirement: 'Reduced fan speed when the laboratory is idle', source: 'Operating logic', kind: 'explicit', implementedIn: 'STANDBY state with standby setpoint', verification: 'Scenario 1; unit test: standby speed < occupied speed' },
  { id: 'R-13', requirement: 'Energy saving compared with a constant-speed system', source: 'Expected results', kind: 'explicit', implementedIn: 'energy.ts baseline comparison; energy view', verification: 'Unit tests on affinity law and savings formula. The amount is calculated, never preset.' },
  { id: 'R-14', requirement: 'Budget and life-cycle cost awareness', source: 'Project management section', kind: 'explicit', implementedIn: 'Life-cycle cost and payback calculators', verification: 'Unit tests: payback is null when there is no saving' },
  { id: 'R-15', requirement: 'Root-cause thinking with a fishbone diagram', source: 'Quality section', kind: 'explicit', implementedIn: 'Workbench fishbone; maintenance diagnostics', verification: 'Review' },
  { id: 'R-16', requirement: 'Five project phases with durations', source: 'Schedule', kind: 'explicit', implementedIn: 'Workbench project view', verification: 'Review. No critical path is computed.' },
  { id: 'S-01', requirement: 'Crusher may only run after extraction is proven', source: 'Simulator directive', kind: 'improvement', implementedIn: 'PRESTART proving; simulated start permission', verification: 'Unit test: no permission before airflow, velocity, pressure and fan are proven' },
  { id: 'S-02', requirement: 'Never stop ventilation on absent motion alone', source: 'Simulator directive', kind: 'improvement', implementedIn: 'Occupancy off-delay; ventilation floor; motion-fault fail-safe', verification: 'Scenario 11; unit test' },
  { id: 'S-03', requirement: 'Critical alarms latch; acknowledge is not clear', source: 'Simulator directive', kind: 'improvement', implementedIn: 'alarms.ts', verification: 'Unit tests on latch, acknowledge, reset' },
  { id: 'S-04', requirement: 'Manual input cannot bypass modeled constraints', source: 'Simulator directive', kind: 'improvement', implementedIn: 'Manual minimum speed can only add ventilation', verification: 'Unit test' },
  { id: 'S-05', requirement: 'Deterministic, repeatable simulation', source: 'Simulator directive', kind: 'improvement', implementedIn: 'Fixed 0.5 s timestep; seeded random numbers', verification: 'Unit test: same seed gives identical run' },
];

/* ------------------------------------------------------------------ */
/* Assumptions, missing information, improvements                      */
/* ------------------------------------------------------------------ */

export interface RegisterRow {
  id: string;
  kind: RegisterKind;
  topic: string;
  detail: string;
  /** What it affects or what would be needed to resolve it. */
  effect: string;
}

export const ASSUMPTIONS: RegisterRow[] = [
  { id: 'A-01', kind: 'assumption', topic: 'Hood opening depth 0.15 m', detail: 'The source gives hood width only. An opening area needs two dimensions.', effect: 'Hood airflow = 2.0 m/s × 0.8 m × 0.15 m × 3600 = 864 m³/h. Changing the depth changes this directly.' },
  { id: 'A-02', kind: 'assumption', topic: 'Hood airflow is additional to general exhaust', detail: 'The simulator treats 1,200 m³/h as general room exhaust and the hood as a separate branch. Combined exhaust is 2,064 m³/h when the hood is open.', effect: 'Hood air is not counted in ACH. The source does not say whether 1,200 m³/h includes the hood.' },
  { id: 'A-03', kind: 'assumption', topic: 'Fan rated 2,800 m³/h, 2.2 kW, 800 Pa system at rated flow', detail: 'No fan is selected in the source and static-pressure calculations are not given.', effect: 'All speed, power and energy figures depend on these. They are demonstration values.' },
  { id: 'A-04', kind: 'assumption', topic: 'Idealised fan and system curves', detail: 'Parabolic fan curve, quadratic system resistance, fan affinity law for power.', effect: 'Real fans, motors and VFDs deviate, most at low speed.' },
  { id: 'A-05', kind: 'assumption', topic: 'Supply tracks exhaust minus 200 m³/h; leakage Q = 51·|ΔP|^0.65', detail: 'No supply system or envelope leakage data in the source.', effect: 'Gives about −8 Pa at design. Real pressure needs a measured leakage characteristic.' },
  { id: 'A-06', kind: 'assumption', topic: 'Well-mixed room for dust and VOC', detail: 'One uniform concentration for the whole room.', effect: 'No spatial gradients, no breathing-zone prediction.' },
  { id: 'A-07', kind: 'assumption', topic: 'Dust generation 600 mg/min, capture efficiency up to 95 %', detail: 'No emission measurement in the source.', effect: 'Dust levels are illustrative only.' },
  { id: 'A-08', kind: 'assumption', topic: 'Dust and temperature thresholds', detail: '3 and 10 mg/m³, 28 and 35 °C are demonstration thresholds.', effect: 'They are not occupational exposure limits and must not be used as such.' },
  { id: 'A-09', kind: 'assumption', topic: 'VOC shown as a dimensionless index', detail: 'The source names carbon filtration but gives no VOC species or rate.', effect: 'The index only shows direction of change.' },
  { id: 'A-10', kind: 'assumption', topic: 'Standby setpoint 6 ACH, floor 4 ACH, boost 16 ACH', detail: 'Chosen for the demonstration. See discrepancy D-01.', effect: 'Drives the energy comparison. A real minimum must come from a hazard assessment.' },
  { id: 'A-11', kind: 'assumption', topic: 'Constant-speed baseline at 75 % speed', detail: 'The baseline fan runs continuously at the speed that delivers the combined design exhaust.', effect: 'Savings are relative to this baseline only.' },
  { id: 'A-12', kind: 'assumption', topic: 'Filter capacities and resistance growth', detail: 'Pre-filter 2,000 g, HEPA 3,000 g; resistance multiplier 1 + 3·loading².', effect: 'Time-to-threshold is a model estimate.' },
  { id: 'A-13', kind: 'assumption', topic: 'Control timings', detail: 'Occupancy delay 60 s, proving 5 s, purge 120 s, alarm delays.', effect: 'Shortened so that a demonstration fits in minutes.' },
  { id: 'A-14', kind: 'assumption', topic: 'Economic inputs', detail: 'Tariff 0.12 JOD/kWh, capital and maintenance costs are placeholders.', effect: 'Enter real values before reading any cost result.' },
];

export const MISSING: RegisterRow[] = [
  { id: 'M-01', kind: 'missing', topic: 'Hood geometry and capture distance', detail: 'Only width is given. No depth, flange, or distance to the dust source.', effect: 'Needed to design a hood and to distinguish face velocity from capture velocity.' },
  { id: 'M-02', kind: 'missing', topic: 'Duct layout, lengths, fittings, static-pressure calculation', detail: 'Not in the readable source text.', effect: 'Needed to select a fan.' },
  { id: 'M-03', kind: 'missing', topic: 'Fan and motor selection', detail: 'No model, curve, power or efficiency.', effect: 'Needed for any real energy figure.' },
  { id: 'M-04', kind: 'missing', topic: 'Supply-air system', detail: 'No make-up air unit, tempering or control method is specified.', effect: 'Needed to design pressure control.' },
  { id: 'M-05', kind: 'missing', topic: 'Envelope leakage and door behaviour', detail: 'No leakage test data.', effect: 'Needed to predict room pressure.' },
  { id: 'M-06', kind: 'missing', topic: 'Contaminant characterisation', detail: 'No dust emission rate, particle size, composition, combustibility or VOC data.', effect: 'Needed for filter selection, exposure assessment and any explosion-protection decision.' },
  { id: 'M-07', kind: 'missing', topic: 'Filter specifications', detail: 'No classes, sizes, initial or final pressure drops.', effect: 'Needed for maintenance thresholds.' },
  { id: 'M-08', kind: 'missing', topic: 'Sensor specifications and calibration', detail: 'Types are named, ranges and accuracy are not.', effect: 'Needed before any alarm setpoint is meaningful.' },
  { id: 'M-09', kind: 'missing', topic: 'Operating schedule and occupancy pattern', detail: 'No hours of use.', effect: 'Needed for an annual energy projection.' },
  { id: 'M-10', kind: 'missing', topic: 'Electricity tariff and equipment prices', detail: 'Not stated.', effect: 'Needed for cost, payback and life-cycle results.' },
  { id: 'M-11', kind: 'missing', topic: 'Some embedded drawings could not be read', detail: 'Several embedded images are in a format that could not be converted. Labels on the AutoCAD drawing are partly illegible.', effect: 'Their content is not represented in this simulator.' },
  { id: 'M-12', kind: 'missing', topic: 'Safety interlock design', detail: 'No hazard study, safety function or integrity requirement is given.', effect: 'The simulator shows control concepts only.' },
];

export const IMPROVEMENTS: RegisterRow[] = [
  { id: 'I-01', kind: 'improvement', topic: 'Prove extraction before the crusher starts', detail: 'Airflow, hood velocity, room pressure and fan feedback must hold for a proving time.', effect: 'Shown in the PRESTART state.' },
  { id: 'I-02', kind: 'improvement', topic: 'Post-operation purge', detail: 'Keep the hood extracting for a set time after the crusher stops.', effect: 'Shown in the PURGE state.' },
  { id: 'I-03', kind: 'improvement', topic: 'Minimum ventilation floor instead of stopping', detail: 'Reduce airflow when unoccupied but never to zero.', effect: 'Resolves discrepancy D-01 in the conservative direction.' },
  { id: 'I-04', kind: 'improvement', topic: 'Compare commanded and measured fan speed', detail: 'Detects a fan that does not follow its command.', effect: 'Shown in scenario 10.' },
  { id: 'I-05', kind: 'improvement', topic: 'Track carbon saturation separately from pressure drop', detail: 'A saturated carbon bed can have a normal pressure drop.', effect: 'Shown in the maintenance view.' },
  { id: 'I-06', kind: 'improvement', topic: 'Signal validity and stale-data handling', detail: 'An invalid reading is never treated as a normal value.', effect: 'Shown in scenarios 11 and 12.' },
  { id: 'I-07', kind: 'improvement', topic: 'Latching critical alarms with acknowledge and reset', detail: 'Acknowledging does not clear; reset needs the cause gone.', effect: 'Shown in the alarm view.' },
  { id: 'I-08', kind: 'improvement', topic: 'Airflow trim against filter loading', detail: 'Fan speed rises to hold airflow as filters load, until authority runs out.', effect: 'Shown in scenarios 6 and 8.' },
];

export const DISCREPANCIES: RegisterRow[] = [
  { id: 'D-01', kind: 'discrepancy', topic: 'Behaviour when the laboratory is idle', detail: 'The source describes running at 20 % capacity, stopping when idle, and never dropping below a safe minimum.', effect: 'The simulator uses a reduced standby setpoint with a ventilation floor and never stops on absent motion.' },
  { id: 'D-02', kind: 'discrepancy', topic: 'Energy saving claim', detail: 'The source states a saving exceeding 40 %. Its worked example, 500 → 320, gives 36 % and uses kW for what is an energy quantity.', effect: 'The simulator calculates the difference from the run. It does not force any figure.' },
  { id: 'D-03', kind: 'discrepancy', topic: 'Budget', detail: 'The source gives 4,000 JOD in one place and a range of 4,000–25,000 JOD in another.', effect: 'Capital cost is a user input. No value is taken as approved.' },
  { id: 'D-04', kind: 'discrepancy', topic: 'Schedule', detail: 'Phase table: 10, 13, 7, 9, 11 days from 1 August. Elsewhere: weeks 1–2 / 3–5 / 6–8 / 9–10, "a month and a half", and an embedded chart of 2, 2, 2, 4, 5 weeks over 12 weeks. One embedded chart and a critical-path statement belong to a different project.', effect: 'All representations are shown side by side. No critical path is calculated.' },
  { id: 'D-05', kind: 'discrepancy', topic: 'Capture velocity versus face velocity', detail: 'The source calls 2.0 m/s a capture velocity but places it at the hood opening.', effect: 'The simulator treats 2.0 m/s as face velocity at the opening.' },
  { id: 'D-06', kind: 'discrepancy', topic: 'Number of filter stages', detail: 'Described as double filtration (HEPA + carbon) in one place and three stages in another.', effect: 'Three stages are modeled.' },
  { id: 'D-07', kind: 'discrepancy', topic: 'Drawing airflows versus calculation', detail: 'The AutoCAD drawing shows a multi-room building with supply grilles labelled near 1,000 L/s. That does not match 1,200 m³/h for one 100 m³ room.', effect: 'The simulator follows the written calculation for a single room.' },
  { id: 'D-08', kind: 'discrepancy', topic: 'Origin of 12 ACH', detail: 'The source attributes 12 ACH to ASHRAE 62.1.', effect: 'The value is used as a stated source requirement. Its basis must be confirmed against the applicable code for the real laboratory.' },
];

/* ------------------------------------------------------------------ */
/* Fishbone (categories and causes as given in the source)             */
/* ------------------------------------------------------------------ */

export interface FishboneCause {
  id: string;
  text: string;
}

export interface FishboneCategory {
  id: string;
  name: string;
  causes: FishboneCause[];
}

export const FISHBONE_EFFECT = 'Ventilation system does not perform as intended';

export const FISHBONE: FishboneCategory[] = [
  { id: 'design', name: 'Design', causes: [{ id: 'F-D1', text: 'Unsuitable duct routes' }, { id: 'F-D2', text: 'Extraction points far from the source' }, { id: 'F-D3', text: 'Weak airflow calculation' }] },
  { id: 'operation', name: 'Operation', causes: [{ id: 'F-O1', text: 'Regulatory delays' }, { id: 'F-O2', text: 'Client changes' }] },
  { id: 'budget', name: 'Budget & policies', causes: [{ id: 'F-B1', text: 'Limited budget' }, { id: 'F-B2', text: 'Non-conforming standards' }, { id: 'F-B3', text: 'Supply delay' }] },
  { id: 'environment', name: 'Environment', causes: [{ id: 'F-E1', text: 'Duct corrosion' }, { id: 'F-E2', text: 'Excess dust; non-resistant materials' }] },
  { id: 'maintenance', name: 'Maintenance', causes: [{ id: 'F-M1', text: 'Difficult filter access' }, { id: 'F-M2', text: 'Long replacement intervals' }, { id: 'F-M3', text: 'Lack of training' }] },
  { id: 'equipment', name: 'Equipment', causes: [{ id: 'F-Q1', text: 'Weak fans' }, { id: 'F-Q2', text: 'Unsuitable filters' }, { id: 'F-Q3', text: 'Motor damage' }] },
];

export const FISHBONE_BY_ID: Record<string, FishboneCause & { category: string }> = Object.fromEntries(
  FISHBONE.flatMap((c) => c.causes.map((cause) => [cause.id, { ...cause, category: c.name }])),
);

/* ------------------------------------------------------------------ */
/* Risk register (derived from the fishbone; no scoring is invented)   */
/* ------------------------------------------------------------------ */

export interface RiskRow {
  id: string;
  risk: string;
  fishbone: string[];
  consequence: string;
  /** Mitigation stated in the source, or '—'. */
  sourceMitigation: string;
  /** How the simulator lets you see it. */
  demonstration: string;
}

export const RISKS: RiskRow[] = [
  { id: 'K-01', risk: 'Filters load faster than replacement interval', fishbone: ['F-M2', 'F-E2'], consequence: 'Airflow falls; fan speed and energy rise; capture is lost when trim runs out', sourceMitigation: 'Automatic maintenance alert at 85 % loading', demonstration: 'Scenarios 6 and 7' },
  { id: 'K-02', risk: 'Fan or motor fails', fishbone: ['F-Q1', 'F-Q3'], consequence: 'Extraction lost; crusher must not run', sourceMitigation: '—', demonstration: 'Scenario 10' },
  { id: 'K-03', risk: 'Duct obstruction or poor routing', fishbone: ['F-D1', 'F-D2', 'F-E1'], consequence: 'Low hood velocity and airflow', sourceMitigation: '—', demonstration: 'Scenario 8' },
  { id: 'K-04', risk: 'Supply and exhaust out of balance', fishbone: ['F-D3'], consequence: 'Room pressure leaves the −12 to −5 Pa range', sourceMitigation: 'Air balancing and smoke test are mentioned for commissioning', demonstration: 'Scenario 9' },
  { id: 'K-05', risk: 'Sensor fails or sticks', fishbone: ['F-M3'], consequence: 'Conditions cannot be verified', sourceMitigation: '—', demonstration: 'Scenarios 11 and 12' },
  { id: 'K-06', risk: 'Delivery or approval delay', fishbone: ['F-O1', 'F-B3'], consequence: 'Schedule slips', sourceMitigation: '7–10 day contingency buffer; alternative suppliers', demonstration: 'Not simulated' },
  { id: 'K-07', risk: 'Budget does not cover the specified equipment', fishbone: ['F-B1'], consequence: 'Under-sized fan or unsuitable filters', sourceMitigation: '—', demonstration: 'Life-cycle cost calculator' },
  { id: 'K-08', risk: 'Hard-to-reach filters and untrained staff', fishbone: ['F-M1', 'F-M3'], consequence: 'Maintenance is postponed', sourceMitigation: 'Predictive maintenance with IoT monitoring', demonstration: 'Maintenance view' },
];

/* ------------------------------------------------------------------ */
/* Equipment specification summary                                     */
/* ------------------------------------------------------------------ */

export interface SpecRow {
  item: string;
  sourceStatement: string;
  simulatorValue: string;
  kind: RegisterKind;
}

export const EQUIPMENT_SPECS: SpecRow[] = [
  { item: 'Laboratory room', sourceStatement: 'Volume 100 m³, negative pressure −12 to −5 Pa', simulatorValue: 'As source', kind: 'explicit' },
  { item: 'Crusher', sourceStatement: 'Dust source served by local exhaust', simulatorValue: 'Dust 600 mg/min, heat 1.5 kW', kind: 'assumption' },
  { item: 'Local exhaust hood', sourceStatement: 'Width 0.6–1.0 m, 2.0 m/s at the opening', simulatorValue: '0.8 m × 0.15 m opening, 864 m³/h', kind: 'assumption' },
  { item: 'General exhaust', sourceStatement: '12 ACH, 1,200 m³/h', simulatorValue: 'As source', kind: 'explicit' },
  { item: 'Supply air', sourceStatement: 'Fresh air supply mentioned; no equipment given', simulatorValue: 'Tracks exhaust minus 200 m³/h', kind: 'assumption' },
  { item: 'Ductwork', sourceStatement: 'Corrosion-resistant material', simulatorValue: '44 % of clean system resistance', kind: 'assumption' },
  { item: 'Pre-filter', sourceStatement: 'First filtration stage', simulatorValue: '2,000 g capacity, 10 % of resistance', kind: 'assumption' },
  { item: 'Activated-carbon filter', sourceStatement: 'Gas and odour stage', simulatorValue: 'Illustrative adsorption budget, 15 % of resistance', kind: 'assumption' },
  { item: 'HEPA filter', sourceStatement: 'Efficiency 99.97 % is stated', simulatorValue: '3,000 g capacity, 31 % of resistance. Efficiency is not modeled.', kind: 'assumption' },
  { item: 'Exhaust fan', sourceStatement: 'Variable speed; IE3 motor mentioned', simulatorValue: '2,800 m³/h and 2.2 kW at 100 %', kind: 'assumption' },
  { item: 'Variable-frequency drive', sourceStatement: 'Speed control by demand', simulatorValue: 'Ramp 5 %/s', kind: 'assumption' },
  { item: 'Sensors', sourceStatement: 'Motion, temperature, dust, differential pressure; IP67 mentioned', simulatorValue: 'Ideal transmitters with optional seeded noise, freeze and no-signal faults', kind: 'assumption' },
  { item: 'Control panel', sourceStatement: 'Monitoring and alerts', simulatorValue: 'Eleven-state supervisory logic (concept only)', kind: 'improvement' },
];

/* ------------------------------------------------------------------ */
/* Project schedule as given in the source                             */
/* ------------------------------------------------------------------ */

export interface PhaseRow {
  n: number;
  name: string;
  days: number;
  start: string;
  /** Day offset from 1 August for drawing. */
  offset: number;
}

export const PHASES: PhaseRow[] = [
  { n: 1, name: 'Engineering design and detailed engineering', days: 10, start: '1 Aug', offset: 0 },
  { n: 2, name: 'Procurement and material supply', days: 13, start: '15 Aug', offset: 14 },
  { n: 3, name: 'Structural and mechanical installation', days: 7, start: '23 Aug', offset: 22 },
  { n: 4, name: 'Electrical system and automatic control', days: 9, start: '1 Sep', offset: 31 },
  { n: 5, name: 'Testing, calibration and handover', days: 11, start: '13 Sep', offset: 43 },
];

export const SCHEDULE_VARIANTS: { label: string; detail: string }[] = [
  { label: 'Phase table', detail: '10, 13, 7, 9 and 11 days, starting 1 Aug, 15 Aug, 23 Aug, 1 Sep and 13 Sep' },
  { label: 'Week ranges', detail: 'Weeks 1–2, 3–5, 6–8 and 9–10' },
  { label: 'Text statement', detail: '"A month and a half" in one place; 6–10 weeks in another' },
  { label: 'Embedded Gantt sheet', detail: 'Durations of 2, 2, 2, 4 and 5 weeks across 12 weeks' },
  { label: 'Unrelated material', detail: 'A September 2025 chart and a critical path through "tasks D and E, 7 days" come from a different project and are not used' },
];

/* ------------------------------------------------------------------ */
/* Standards named in the source                                       */
/* ------------------------------------------------------------------ */

export interface StandardRow {
  name: string;
  howSourceUsesIt: string;
  relevance: string;
}

export const STANDARDS: StandardRow[] = [
  { name: 'ASHRAE (62.1 is cited)', howSourceUsesIt: 'Given as the origin of 12 ACH', relevance: 'Ventilation rates for a real laboratory must be set from the applicable code and a hazard assessment by a qualified engineer.' },
  { name: 'OSHA', howSourceUsesIt: 'Named for worker protection', relevance: 'Exposure limits depend on the actual substances. The dust thresholds in this simulator are not exposure limits.' },
  { name: 'ATEX', howSourceUsesIt: 'Named for explosive atmospheres', relevance: 'Applies only if a hazardous-area study finds combustible dust or vapour. No such study is in the source.' },
  { name: 'ISO 14001', howSourceUsesIt: 'Named for environmental management', relevance: 'A management-system standard for an organisation. Software cannot comply with it.' },
  { name: 'IP67', howSourceUsesIt: 'Named for sensor enclosures', relevance: 'An ingress-protection rating of physical hardware. Not represented.' },
  { name: 'IE3', howSourceUsesIt: 'Named for motor efficiency', relevance: 'A motor efficiency class. The power model here uses the affinity law and no motor efficiency curve.' },
  { name: 'HEPA 99.97 %', howSourceUsesIt: 'Stated filter efficiency', relevance: 'Filter efficiency is established by testing of the installed filter. Not modeled.' },
];

/* ------------------------------------------------------------------ */
/* Limitations                                                         */
/* ------------------------------------------------------------------ */

export const MODEL_LIMITS: { topic: string; text: string }[] = [
  { topic: 'Airflow', text: 'One fan, two branches, idealised curves. No duct network calculation, no balancing dampers, no wind or stack effect.' },
  { topic: 'Air movement in the room', text: 'The moving particles are an illustration driven by the simulated flow rates. This is not computational fluid dynamics and shows nothing about real air patterns.' },
  { topic: 'Room pressure', text: 'A single leakage equation. Real pressure depends on measured envelope leakage, doors and adjacent spaces.' },
  { topic: 'Contaminants', text: 'Well-mixed room with assumed generation. No breathing-zone concentration, no particle size, no chemistry.' },
  { topic: 'Temperature', text: 'One lumped temperature. No cooling coil, humidity or comfort model.' },
  { topic: 'Filters', text: 'Loading from assumed dust mass and assumed capacity. Filter efficiency and leakage are not modeled.' },
  { topic: 'Energy', text: 'Ideal affinity law for fan power only. No motor, drive, supply-fan or air-conditioning energy.' },
  { topic: 'Economics', text: 'Undiscounted, with placeholder costs. Not a financial appraisal.' },
  { topic: 'Control logic', text: 'A teaching model of supervisory logic. It has no safety integrity, no redundancy and no hardware.' },
  { topic: 'Sensors', text: 'Ideal sensors with optional noise and two fault modes. No drift, lag or calibration error.' },
];

export const SIM_VS_REAL: { simulated: string; real: string }[] = [
  { simulated: 'Airflow from a model equation', real: 'Airflow measured by traverse or calibrated station during commissioning' },
  { simulated: 'Hood velocity from flow ÷ assumed area', real: 'Face and capture velocity measured with an anemometer; smoke test for capture' },
  { simulated: 'Room pressure from an assumed leakage curve', real: 'Differential pressure measured with doors closed and open' },
  { simulated: 'Extraction proving in software', real: 'Interlock designed, built and validated to a determined integrity requirement' },
  { simulated: 'Alarm thresholds chosen for demonstration', real: 'Thresholds set from hazard assessment and exposure limits' },
  { simulated: 'Energy from the affinity law', real: 'Energy from metered consumption over a representative period' },
  { simulated: 'Tests of the software model', real: 'Factory and site acceptance tests of the installed system' },
];
