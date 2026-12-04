import { ALARM_HISTORY_MAX } from '../configuration/defaults';
import type { AlarmCode, AlarmDef, AlarmRecord, AlarmState } from '../types';

const d = (code: AlarmCode, severity: AlarmDef['severity'], component: AlarmDef['component'], latching: boolean): AlarmDef => ({ code, severity, component, latching });

/** Alarm catalogue. Every critical alarm latches: cause cleared + acknowledged + reset are all required. */
export const ALARM_DEFS: readonly AlarmDef[] = [
  d('EMERGENCY', 'critical', 'panel', true),
  d('FAN_FAIL', 'critical', 'fan', true),
  d('AIRFLOW_LOW', 'critical', 'generalExhaust', true),
  d('HOOD_VEL_LOW', 'critical', 'hood', true),
  d('EXTRACTION_NOT_PROVEN', 'critical', 'hood', true),
  d('PRESSURE_CRIT', 'critical', 'room', true),
  d('DUST_CRIT', 'critical', 'sensDust', true),
  d('TEMP_CRIT', 'critical', 'sensTemp', true),
  d('FILTER_BLOCKED', 'critical', 'prefilter', true),
  d('SENSOR_ROOMDP', 'critical', 'sensRoomDp', true),
  d('SENSOR_FLOW', 'critical', 'sensFlow', true),
  d('SENSOR_HOODVEL', 'critical', 'hood', true),
  d('SENSOR_FANSPEED', 'critical', 'vfd', true),
  d('INIT_FAILED', 'critical', 'panel', true),
  d('RECOVERY_FAILED', 'critical', 'panel', true),
  d('AIRFLOW_DEV', 'warning', 'generalExhaust', false),
  d('PRESSURE_DEV', 'warning', 'room', false),
  d('DUST_HIGH', 'warning', 'sensDust', false),
  d('VOC_HIGH', 'warning', 'sensDust', false),
  d('TEMP_HIGH', 'warning', 'sensTemp', false),
  d('FILTER_PRE_MAINT', 'warning', 'prefilter', false),
  d('FILTER_HEPA_MAINT', 'warning', 'hepa', false),
  d('CARBON_SAT', 'warning', 'carbon', false),
  d('SENSOR_MOTION', 'warning', 'sensMotion', false),
  d('SENSOR_DUST', 'warning', 'sensDust', false),
  d('SENSOR_VOC', 'warning', 'sensDust', false),
  d('SENSOR_TEMP', 'warning', 'sensTemp', false),
  d('SENSOR_FILTERDP', 'warning', 'sensFilterDp', false),
];

export const ALARM_DEF_BY_CODE: Record<AlarmCode, AlarmDef> = Object.fromEntries(ALARM_DEFS.map((a) => [a.code, a])) as Record<AlarmCode, AlarmDef>;

/** A non-latching alarm that re-triggers within this window re-opens its previous record. */
export const REOPEN_WINDOW_S = 10;

export const emptyAlarmState = (): AlarmState => ({ records: [], nextSeq: 1 });

export const activeAlarms = (state: AlarmState): AlarmRecord[] => state.records.filter((r) => r.status === 'active');

export const isAlarmActive = (state: AlarmState, code: AlarmCode): boolean => state.records.some((r) => r.status === 'active' && r.code === code);

export function activeCriticalCodes(state: AlarmState): AlarmCode[] {
  return state.records.filter((r) => r.status === 'active' && r.severity === 'critical').map((r) => r.code);
}

/**
 * Advance the alarm list by one step.
 * - One active record per alarm code (no flooding).
 * - Non-latching alarms clear when their condition clears.
 * - Latching alarms clear only when: condition gone AND acknowledged AND a reset was requested.
 * - Acknowledging never clears anything.
 */
export function updateAlarms(state: AlarmState, conditions: Partial<Record<AlarmCode, boolean>>, t: number, resetRequested: boolean): AlarmState {
  let records = state.records;
  let nextSeq = state.nextSeq;
  let changed = false;
  const mutate = (index: number, patch: Partial<AlarmRecord>): void => {
    if (!changed) {
      records = records.slice();
      changed = true;
    }
    records[index] = { ...records[index]!, ...patch };
  };

  for (const def of ALARM_DEFS) {
    const condition = conditions[def.code] === true;
    const index = records.findIndex((r) => r.code === def.code && r.status === 'active');
    if (index >= 0) {
      const record = records[index]!;
      if (record.conditionActive !== condition) mutate(index, { conditionActive: condition });
      if (!condition) {
        const mayClear = def.latching ? resetRequested && record.acknowledged : true;
        if (mayClear) mutate(index, { status: 'cleared', clearedAt: t, conditionActive: false });
      }
      continue;
    }
    if (!condition) continue;
    const reopen = def.latching ? -1 : findLastIndex(records, (r) => r.code === def.code && r.clearedAt !== null && t - r.clearedAt <= REOPEN_WINDOW_S);
    if (reopen >= 0) {
      mutate(reopen, { status: 'active', clearedAt: null, conditionActive: true, occurrences: records[reopen]!.occurrences + 1 });
      continue;
    }
    if (!changed) {
      records = records.slice();
      changed = true;
    }
    records.push({
      id: `ALM-${String(nextSeq).padStart(4, '0')}`,
      code: def.code,
      severity: def.severity,
      component: def.component,
      raisedAt: t,
      status: 'active',
      conditionActive: true,
      acknowledged: false,
      acknowledgedAt: null,
      clearedAt: null,
      occurrences: 1,
    });
    nextSeq += 1;
  }

  if (!changed) return state;
  return { records: boundHistory(records), nextSeq };
}

/** Keep the log bounded: drop the oldest CLEARED records first, never an active one. */
function boundHistory(records: AlarmRecord[]): AlarmRecord[] {
  if (records.length <= ALARM_HISTORY_MAX) return records;
  let excess = records.length - ALARM_HISTORY_MAX;
  return records.filter((r) => {
    if (excess > 0 && r.status === 'cleared') {
      excess -= 1;
      return false;
    }
    return true;
  });
}

function findLastIndex<T>(items: readonly T[], predicate: (item: T) => boolean): number {
  for (let i = items.length - 1; i >= 0; i -= 1) if (predicate(items[i]!)) return i;
  return -1;
}

export function acknowledgeAlarm(state: AlarmState, id: string, t: number): AlarmState {
  const index = state.records.findIndex((r) => r.id === id && !r.acknowledged);
  if (index < 0) return state;
  const records = state.records.slice();
  records[index] = { ...records[index]!, acknowledged: true, acknowledgedAt: t };
  return { ...state, records };
}

export function acknowledgeAll(state: AlarmState, t: number): AlarmState {
  if (!state.records.some((r) => !r.acknowledged)) return state;
  return { ...state, records: state.records.map((r) => (r.acknowledged ? r : { ...r, acknowledged: true, acknowledgedAt: t })) };
}

export interface ResetReadiness {
  ready: boolean;
  /** Latched alarms whose cause is still present. */
  causePresent: AlarmCode[];
  /** Latched alarms not yet acknowledged. */
  unacknowledged: AlarmCode[];
}

/** What still blocks a reset. Used by the HMI to explain why Reset would do nothing. */
export function resetReadiness(state: AlarmState): ResetReadiness {
  const latched = state.records.filter((r) => r.status === 'active' && ALARM_DEF_BY_CODE[r.code].latching);
  const causePresent = latched.filter((r) => r.conditionActive).map((r) => r.code);
  const unacknowledged = latched.filter((r) => !r.acknowledged).map((r) => r.code);
  return { ready: latched.length > 0 && causePresent.length === 0 && unacknowledged.length === 0, causePresent, unacknowledged };
}
