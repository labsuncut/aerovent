import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, DEFAULT_SEED, SIM_DT_S } from '../configuration/defaults';
import { activeAlarms } from '../engineering/alarms';
import { applyInputs, createInitialState, stepSimulation } from '../engineering/simulation';
import type { OperatingState, Scenario, ScenarioEvent, SimState } from '../types';

/**
 * Golden reference for the MATLAB port in /matlab.
 * The MATLAB check script (matlab/aerovent_check.m) replays the same scripted run and compares
 * its numbers with this file. This test fails if the engine and the committed reference drift apart.
 * Regenerate with:  UPDATE_MATLAB_REF=1 npm test
 */
const REF_PATH = resolve(dirname(fileURLToPath(import.meta.url)), '../../matlab/aerovent_reference.csv');

/** Order must match MODES in matlab/aerovent_run.m (1-based there). */
const MODES: OperatingState[] = ['INIT', 'STANDBY', 'OCCUPIED', 'PRESTART', 'ACTIVE', 'ELEVATED', 'PURGE', 'MAINT_REQUIRED', 'FAULT', 'EMERGENCY', 'RECOVERY'];

const RUN_SECONDS = 700;
const SAMPLE_EVERY_STEPS = 4;

const ev = (t: number, rest: Omit<ScenarioEvent, 't' | 'note'>): ScenarioEvent => ({ t, note: { en: '', ar: '' }, ...rest });

/** Must match the event list in matlab/aerovent_check.m. */
const CHECK_SCENARIO: Scenario = {
  id: 'matlab-check',
  index: 0,
  name: { en: 'MATLAB check run', ar: '' },
  summary: { en: '', ar: '' },
  expect: { en: '', ar: '' },
  events: [
    ev(8, { set: { occupants: 1 } }),
    ev(25, { set: { crusherRequest: true } }),
    ev(70, { set: { dustGenMultiplier: 8 } }),
    ev(200, { set: { dustGenMultiplier: 1 } }),
    ev(260, { set: { crusherRequest: false } }),
    ev(420, { set: { fanFault: true } }),
    ev(450, { set: { fanFault: false } }),
    ev(500, { command: { type: 'ackAll' } }),
    ev(505, { command: { type: 'reset' } }),
    ev(560, { set: { occupants: 0 } }),
  ],
};

const HEADER = [
  'noise', 't', 'mode', 'fanSpeed', 'qTotal', 'qGeneral', 'qLev', 'qSupply', 'roomDp', 'hoodVel', 'dust', 'voc', 'temp',
  'loadPre', 'loadHepa', 'carbonSat', 'powerKw', 'smartKwh', 'baselineKwh', 'speedCmd', 'permit', 'crusherRunning', 'activeAlarms',
];

function row(noise: boolean, s: SimState): string {
  const p = s.plant;
  const values = [
    noise ? 1 : 0, s.t, MODES.indexOf(s.control.mode) + 1, p.fanSpeed, p.qTotalM3h, p.qGeneralM3h, p.qLevM3h, p.qSupplyM3h, p.roomDpPa, p.hoodVelocity,
    p.dustMgM3, p.vocIdx, p.tempC, p.prefilter.loading, p.hepa.loading, p.carbon.saturation, p.powerKw, s.energy.smartKwh, s.energy.baselineKwh,
    s.control.speedCmd, s.control.permit ? 1 : 0, s.control.crusherRunning ? 1 : 0, activeAlarms(s.alarms).length,
  ];
  return values.map((v) => (Number.isInteger(v) ? String(v) : v.toPrecision(15))).join(',');
}

function generate(): string {
  const lines = [HEADER.join(',')];
  for (const noise of [false, true]) {
    let s = applyInputs(createInitialState(DEFAULT_CONFIG, DEFAULT_SEED, CHECK_SCENARIO.id), { noiseEnabled: noise });
    const steps = Math.round(RUN_SECONDS / SIM_DT_S);
    for (let i = 1; i <= steps; i += 1) {
      s = stepSimulation(s, DEFAULT_CONFIG, CHECK_SCENARIO);
      if (i % SAMPLE_EVERY_STEPS === 0) lines.push(row(noise, s));
    }
  }
  return `${lines.join('\n')}\n`;
}

describe('MATLAB port reference', () => {
  it('committed reference matches the current engine', () => {
    const csv = generate();
    if (process.env.UPDATE_MATLAB_REF === '1' || !existsSync(REF_PATH)) {
      mkdirSync(dirname(REF_PATH), { recursive: true });
      writeFileSync(REF_PATH, csv);
    }
    expect(readFileSync(REF_PATH, 'utf8')).toBe(csv);
  });

  it('check run visits the operating states the port must reproduce', () => {
    const visited = new Set(
      generate()
        .split('\n')
        .slice(1)
        .filter((l) => l.startsWith('0,'))
        .map((l) => MODES[Number(l.split(',')[2]) - 1]),
    );
    for (const mode of ['INIT', 'OCCUPIED', 'PRESTART', 'ACTIVE', 'ELEVATED', 'PURGE', 'FAULT', 'RECOVERY', 'STANDBY'] as const) {
      expect(visited.has(mode), mode).toBe(true);
    }
  });
});
