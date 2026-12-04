import { useMemo, useState } from 'react';
import { ALARM_DEF_BY_CODE, resetReadiness } from '../../engineering/alarms';
import { useT } from '../../localization/i18n';
import { ALARM_TEXT, type UiKey } from '../../localization/strings';
import { actions, getState, useApp } from '../../state/store';
import type { AlarmRecord } from '../../types';
import { exportAlarms, exportTelemetry } from '../../utilities/csv';
import { fmtClock, fmtDuration } from '../../utilities/format';
import { Num, Panel, StatusBadge } from '../common/ui';
import { EQUIPMENT } from '../laboratory/equipment';

type FilterId = 'all' | 'active' | 'cleared' | 'unacked' | 'critical' | 'warning';

const FILTERS: { id: FilterId; test: (r: AlarmRecord) => boolean }[] = [
  { id: 'all', test: () => true },
  { id: 'active', test: (r) => r.status === 'active' },
  { id: 'unacked', test: (r) => !r.acknowledged },
  { id: 'critical', test: (r) => r.severity === 'critical' },
  { id: 'warning', test: (r) => r.severity === 'warning' },
  { id: 'cleared', test: (r) => r.status === 'cleared' },
];

export function AlarmsView() {
  const { t, tp, tr } = useT();
  const alarms = useApp((s) => s.sim.alarms);
  const simT = useApp((s) => s.sim.t);
  const [filter, setFilter] = useState<FilterId>('all');
  const readiness = useMemo(() => resetReadiness(alarms), [alarms]);
  const hasLatched = readiness.ready || readiness.causePresent.length + readiness.unacknowledged.length > 0;
  const counts = useMemo(() => Object.fromEntries(FILTERS.map((f) => [f.id, alarms.records.filter(f.test).length])) as Record<FilterId, number>, [alarms]);
  const rows = useMemo(() => {
    const test = FILTERS.find((f) => f.id === filter)!.test;
    return alarms.records.filter(test).sort((a, b) => b.raisedAt - a.raisedAt || b.id.localeCompare(a.id));
  }, [alarms, filter]);

  return (
    <div className="page" data-testid="view-alarms">
      <Panel
        title={t('alarmsTitle')}
        actions={
          <>
            <button type="button" className="btn" onClick={() => actions.command({ type: 'ackAll' })} disabled={counts.unacked === 0} data-testid="alarms-ack-all">
              {t('ackAll')}
            </button>
            <button type="button" className="btn" onClick={() => actions.command({ type: 'reset' })} disabled={!hasLatched} data-testid="alarms-reset">
              {t('resetFaults')}
            </button>
            <button type="button" className="btn" onClick={() => exportTelemetry(getState().sim)} data-testid="export-telemetry">
              {t('exportTelemetry')}
            </button>
            <button type="button" className="btn" onClick={() => exportAlarms(getState().sim)} data-testid="export-alarms">
              {t('exportAlarms')}
            </button>
          </>
        }
        note={t('exportNote')}
      >
        <div className="tabs" role="group" aria-label={t('filter')}>
          {FILTERS.map((f) => (
            <button key={f.id} type="button" className={`tab ${filter === f.id ? 'tab-active' : ''}`} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)} data-testid={`alarm-filter-${f.id}`}>
              {t(f.id as UiKey)} <Num className="count">{counts[f.id]}</Num>
            </button>
          ))}
        </div>

        {hasLatched && (
          <p className={`callout ${readiness.ready ? '' : 'callout-warning'}`} style={{ marginTop: 8 }} data-testid="reset-readiness">
            {readiness.ready ? (
              t('resetReady')
            ) : (
              <>
                {readiness.causePresent.length > 0 && (
                  <span>
                    {t('resetHintCause')} <Num>{readiness.causePresent.join(', ')}</Num>{' '}
                  </span>
                )}
                {readiness.unacknowledged.length > 0 && (
                  <span>
                    {t('resetHintAck')} <Num>{readiness.unacknowledged.join(', ')}</Num>
                  </span>
                )}
              </>
            )}
          </p>
        )}

        {rows.length === 0 ? (
          <p className="empty" style={{ marginTop: 10 }}>
            {t('alarmsEmpty')}
          </p>
        ) : (
          <div className="table-wrap" style={{ marginTop: 8, maxHeight: '62vh' }}>
            <table data-testid="alarm-table">
              <thead>
                <tr>
                  <th>{t('col.id')}</th>
                  <th>{t('col.time')}</th>
                  <th>{t('col.severity')}</th>
                  <th>{t('col.component')}</th>
                  <th>{t('col.description')}</th>
                  <th>{t('col.trigger')}</th>
                  <th>{t('col.status')}</th>
                  <th>{t('col.ack')}</th>
                  <th>{t('col.resolved')}</th>
                  <th>{t('col.duration')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} data-code={r.code} data-status={r.status} data-acked={r.acknowledged}>
                    <td>
                      <Num>{r.id}</Num>
                    </td>
                    <td>
                      <Num>{fmtClock(r.raisedAt)}</Num>
                    </td>
                    <td>
                      <StatusBadge status={r.severity} label={t(r.severity)} />
                    </td>
                    <td>{tr(EQUIPMENT[r.component].name)}</td>
                    <td>
                      {tp(ALARM_TEXT[r.code].desc)}
                      <div className="field-help">
                        <Num>{r.code}</Num>
                        {ALARM_DEF_BY_CODE[r.code].latching && <> · {t('latching')}</>}
                        {r.occurrences > 1 && (
                          <>
                            {' '}
                            · {t('occurrences')} <Num>×{r.occurrences}</Num>
                          </>
                        )}
                      </div>
                    </td>
                    <td>{tp(ALARM_TEXT[r.code].trigger)}</td>
                    <td>
                      {r.status === 'active' ? t('active') : t('cleared')}
                      {r.status === 'active' && <div className="field-help">{r.conditionActive ? t('causePresent') : t('causeGone')}</div>}
                    </td>
                    <td>
                      {r.acknowledged ? (
                        <Num>{r.acknowledgedAt === null ? '—' : fmtClock(r.acknowledgedAt)}</Num>
                      ) : (
                        <button type="button" className="btn btn-small" onClick={() => actions.command({ type: 'ack', id: r.id })} data-testid={`ack-${r.id}`}>
                          {t('ack')}
                        </button>
                      )}
                    </td>
                    <td>
                      <Num>{r.clearedAt === null ? '—' : fmtClock(r.clearedAt)}</Num>
                    </td>
                    <td>
                      <Num>{fmtDuration((r.clearedAt ?? simT) - r.raisedAt)}</Num>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
