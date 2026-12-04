import { useSyncExternalStore } from 'react';
import { DEFAULT_CONFIG, DEFAULT_SEED, SIM_DT_S, validateConfig, validateParam } from '../configuration/defaults';
import { FREE_SCENARIO, SCENARIO_BY_ID } from '../engineering/scenarios';
import { applyCommand, applyInputs, createInitialState, stepSimulation } from '../engineering/simulation';
import type { EquipmentId, OperatorCommand, SensorFault, SensorId, SimConfig, SimInputs, SimState } from '../types';

export type Lang = 'en' | 'ar';
export type ViewId = 'overview' | 'scenarios' | 'energy' | 'maintenance' | 'alarms' | 'workbench' | 'limits';
export const SPEEDS = [1, 5, 20, 60, 300] as const;

export interface AppState {
  /** The single authoritative simulation state. Every gauge, chart, animation and export reads this. */
  sim: SimState;
  cfg: SimConfig;
  running: boolean;
  speed: number;
  lang: Lang;
  view: ViewId;
  selected: EquipmentId | null;
  guided: boolean;
}

const MAX_STEPS_PER_FRAME = 80;
const NOTIFY_INTERVAL_MS = 125;

let state: AppState = {
  sim: createInitialState(DEFAULT_CONFIG, DEFAULT_SEED, 'free'),
  cfg: DEFAULT_CONFIG,
  running: false,
  speed: 5,
  lang: 'en',
  view: 'overview',
  selected: null,
  guided: true,
};

const listeners = new Set<() => void>();
let accumulatorS = 0;
let pendingReset = false;
let lastNotify = 0;
let dirty = false;

function emit(): void {
  dirty = false;
  lastNotify = typeof performance !== 'undefined' ? performance.now() : 0;
  for (const listener of listeners) listener();
}

function set(patch: Partial<AppState>, immediate = true): void {
  state = { ...state, ...patch };
  if (immediate) emit();
  else dirty = true;
}

export const getState = (): AppState => state;

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Subscribe a component to one slice of the store. Selectors must return stable references/primitives. */
export function useApp<T>(selector: (s: AppState) => T): T {
  return useSyncExternalStore(
    subscribe,
    () => selector(state),
    () => selector(state),
  );
}

/**
 * Advance simulated time by `realDtMs` of wall-clock time × speed.
 * Rendering frame rate only decides how many fixed steps run — never the size of a step.
 */
export function advance(realDtMs: number): void {
  if (!state.running) return;
  accumulatorS += (Math.min(realDtMs, 250) / 1000) * state.speed;
  let steps = Math.floor(accumulatorS / SIM_DT_S);
  if (steps <= 0) return;
  accumulatorS -= steps * SIM_DT_S;
  if (steps > MAX_STEPS_PER_FRAME) {
    steps = MAX_STEPS_PER_FRAME;
    accumulatorS = 0;
  }
  const scenario = SCENARIO_BY_ID[state.sim.scenario.id] ?? FREE_SCENARIO;
  let sim = state.sim;
  for (let i = 0; i < steps; i += 1) {
    sim = stepSimulation(sim, state.cfg, scenario, pendingReset);
    pendingReset = false;
  }
  const now = performance.now();
  set({ sim }, now - lastNotify >= NOTIFY_INTERVAL_MS);
}

/** Called once per animation frame so throttled updates are never lost. */
export function flush(): void {
  if (dirty && performance.now() - lastNotify >= NOTIFY_INTERVAL_MS) emit();
}

export const actions = {
  setRunning(running: boolean): void {
    set({ running });
  },
  toggleRunning(): void {
    set({ running: !state.running });
  },
  setSpeed(speed: number): void {
    set({ speed });
  },
  setLang(lang: Lang): void {
    set({ lang });
  },
  setView(view: ViewId): void {
    set({ view });
  },
  select(selected: EquipmentId | null): void {
    set({ selected });
  },
  setGuided(guided: boolean): void {
    set({ guided });
  },
  /** Advance exactly one fixed timestep while paused. */
  stepOnce(): void {
    const scenario = SCENARIO_BY_ID[state.sim.scenario.id] ?? FREE_SCENARIO;
    set({ sim: stepSimulation(state.sim, state.cfg, scenario, pendingReset) });
    pendingReset = false;
  },
  /** Restore the initial simulation state for the current scenario and configuration. */
  reset(): void {
    accumulatorS = 0;
    pendingReset = false;
    set({ sim: createInitialState(state.cfg, DEFAULT_SEED, state.sim.scenario.id), running: false });
  },
  loadScenario(id: string, autoStart = true): void {
    accumulatorS = 0;
    pendingReset = false;
    set({ sim: createInitialState(state.cfg, DEFAULT_SEED, SCENARIO_BY_ID[id] ? id : 'free'), running: autoStart });
  },
  setInputs(patch: Partial<Omit<SimInputs, 'sensorFaults'>>): void {
    set({ sim: applyInputs(state.sim, patch) });
  },
  setSensorFault(id: SensorId, fault: SensorFault): void {
    set({ sim: applyInputs(state.sim, {}, { [id]: fault }) });
  },
  command(command: OperatorCommand): void {
    const result = applyCommand(state.sim, command);
    pendingReset = pendingReset || result.reset;
    set({ sim: result.state });
  },
  /** Change one configuration value. Rejected (returns the reason) if invalid. */
  setConfig(key: keyof SimConfig, value: number): string | null {
    const error = validateParam(key, value);
    if (error) return error;
    const next = { ...state.cfg, [key]: value };
    const problems = validateConfig(next);
    if (problems.length > 0) return problems[0] ?? 'Invalid configuration';
    set({ cfg: next });
    return null;
  },
  restoreDefaults(): void {
    set({ cfg: DEFAULT_CONFIG });
  },
};
