import { useEffect } from 'react';
import { AlarmsView } from './components/alarms/AlarmsView';
import { EnergyView } from './components/analytics/EnergyView';
import { ScenarioLab } from './components/controls/ScenarioLab';
import { MODE_STATUS, Overview } from './components/dashboard/Overview';
import { StatusGlyph, Num } from './components/common/ui';
import { MaintenanceView } from './components/monitoring/MaintenanceView';
import { LimitationsView } from './components/workbench/LimitationsView';
import { Workbench } from './components/workbench/Workbench';
import { SCENARIO_BY_ID } from './engineering/scenarios';
import { useSimulationLoop } from './hooks/useSimulationLoop';
import { useT } from './localization/i18n';
import { STATE_NAMES } from './localization/strings';
import { SPEEDS, actions, useApp, type ViewId } from './state/store';
import { fmtClock } from './utilities/format';

const VIEWS: ViewId[] = ['overview', 'scenarios', 'energy', 'maintenance', 'alarms', 'workbench', 'limits'];

function TopBar() {
  const { t, tp, tr, lang } = useT();
  const running = useApp((s) => s.running);
  const speed = useApp((s) => s.speed);
  const simT = useApp((s) => s.sim.t);
  const mode = useApp((s) => s.sim.control.mode);
  const scenarioId = useApp((s) => s.sim.scenario.id);
  const activeCount = useApp((s) => s.sim.alarms.records.reduce((n, a) => n + (a.status === 'active' ? 1 : 0), 0));
  const unacked = useApp((s) => s.sim.alarms.records.reduce((n, a) => n + (a.status === 'active' && !a.acknowledged ? 1 : 0), 0));
  const critical = useApp((s) => s.sim.alarms.records.some((a) => a.status === 'active' && a.severity === 'critical'));
  const status = MODE_STATUS[mode];
  return (
    <header className="topbar">
      <div className="brand">
        <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true">
          <path d="M5 24 16 6l11 18" fill="none" stroke="var(--accent)" strokeWidth="2.6" strokeLinejoin="round" />
          <path d="M10.5 19h11" stroke="var(--accent-2)" strokeWidth="2.6" />
          <path d="M13 14.5h6" stroke="var(--accent-2)" strokeWidth="1.6" opacity=".6" />
        </svg>
        <div>
          <h1>AEROVENT</h1>
          <p>{t('brandTag')}</p>
        </div>
      </div>
      <div className={`top-mode top-mode-${status}`} title={t('mode')}>
        <StatusGlyph status={status} size={13} />
        <span data-testid="top-mode">{tp(STATE_NAMES[mode])}</span>
      </div>
      <button type="button" className={`top-alarms ${critical ? 'top-alarms-critical' : activeCount > 0 ? 'top-alarms-warning' : ''} ${unacked > 0 ? 'top-alarms-unacked' : ''}`} onClick={() => actions.setView('alarms')} data-testid="top-alarms">
        <StatusGlyph status={critical ? 'critical' : activeCount > 0 ? 'warning' : 'normal'} size={13} />
        <span>{t('activeAlarms')}</span>
        <Num className="count">{activeCount}</Num>
      </button>
      <div className="sim-controls" role="group" aria-label={t('simTime')}>
        <div className="sim-clock">
          <span className="sim-clock-label">
            {t('simTime')} · {tr((SCENARIO_BY_ID[scenarioId] ?? SCENARIO_BY_ID.free!).name)}
          </span>
          <Num className="sim-clock-value">
            <span data-testid="sim-time" data-seconds={simT}>
              {fmtClock(simT)}
            </span>
          </Num>
        </div>
        <button type="button" className={`btn btn-primary ${running ? 'btn-running' : ''}`} onClick={actions.toggleRunning} data-testid="run-toggle" aria-pressed={running}>
          <span aria-hidden="true">{running ? '❚❚' : '▶'}</span> {running ? t('pause') : t('run')}
        </button>
        <button type="button" className="btn" onClick={actions.stepOnce} disabled={running} data-testid="step-once">
          {t('step')}
        </button>
        <label className="speed">
          <span>{t('speed')}</span>
          <select value={speed} onChange={(e) => actions.setSpeed(Number(e.target.value))} data-testid="speed">
            {SPEEDS.map((s) => (
              <option key={s} value={s}>
                {s}×
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="btn" onClick={actions.reset} data-testid="reset-sim">
          {t('reset')}
        </button>
      </div>
      <button type="button" className="btn lang" onClick={() => actions.setLang(lang === 'en' ? 'ar' : 'en')} data-testid="lang-toggle" aria-label={t('language')} lang={lang === 'en' ? 'ar' : 'en'}>
        {lang === 'en' ? 'العربية' : 'English'}
      </button>
    </header>
  );
}

export function App() {
  useSimulationLoop();
  const { t, lang } = useT();
  const view = useApp((s) => s.view);

  // Keep document language/direction in step with the selected language.
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  return (
    <div className="app">
      <a className="skip" href="#main">
        Skip to content
      </a>
      <TopBar />
      <p className="sim-banner" role="note" data-testid="sim-banner">
        {t('simBanner')}
      </p>
      <nav className="nav" aria-label="Sections">
        {VIEWS.map((id) => (
          <button key={id} type="button" className={`nav-item ${view === id ? 'nav-active' : ''}`} aria-current={view === id ? 'page' : undefined} onClick={() => actions.setView(id)} data-testid={`nav-${id}`}>
            {t(`nav.${id}`)}
          </button>
        ))}
      </nav>
      <main id="main" className="main" tabIndex={-1}>
        {view === 'overview' && <Overview />}
        {view === 'scenarios' && <ScenarioLab />}
        {view === 'energy' && <EnergyView />}
        {view === 'maintenance' && <MaintenanceView />}
        {view === 'alarms' && <AlarmsView />}
        {view === 'workbench' && <Workbench />}
        {view === 'limits' && <LimitationsView />}
      </main>
    </div>
  );
}
