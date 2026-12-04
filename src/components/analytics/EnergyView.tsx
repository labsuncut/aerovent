import { useMemo } from 'react';
import { lifeCycleCost, projectAnnual, savingsPercent, simplePaybackYears } from '../../engineering/energy';
import { useT } from '../../localization/i18n';
import { useApp } from '../../state/store';
import type { SimConfig } from '../../types';
import { fmt, fmtDuration, fmtMoney } from '../../utilities/format';
import { TrendChart } from '../common/TrendChart';
import { Num, Panel, ParamField } from '../common/ui';

const ECON_KEYS: (keyof SimConfig)[] = [
  'tariffJodPerKwh',
  'annualOperatingHours',
  'emissionFactorKgPerKwh',
  'baselineSpeedPct',
  'fanRatedPowerKw',
  'capexBaselineJod',
  'capexSmartJod',
  'maintBaselineJodPerYear',
  'maintSmartJodPerYear',
  'lifecycleYears',
];

function Stat({ label, value, unit, sub, tone, testId }: { label: string; value: string; unit?: string; sub?: string; tone?: 'positive' | 'negative'; testId?: string }) {
  return (
    <div className={`stat ${tone ? `stat-${tone}` : ''}`} data-testid={testId}>
      <span className="stat-label">{label}</span>
      <span className="stat-value">
        {value}
        {unit && <span className="result-unit"> {unit}</span>}
      </span>
      {sub && <span className="stat-sub">{sub}</span>}
    </div>
  );
}

function Bar({ label, value, max, accent }: { label: string; value: number; max: number; accent?: boolean }) {
  return (
    <div className="bar-row">
      <span>{label}</span>
      <div className="bar-track" aria-hidden="true">
        <span className={`bar-fill ${accent ? 'bar-fill-accent' : ''}`} style={{ width: `${max > 0 ? Math.min(100, (value / max) * 100) : 0}%` }} />
      </div>
      <Num>{fmtMoney(value, 0)}</Num>
    </div>
  );
}

export function EnergyView() {
  const { t } = useT();
  const energy = useApp((s) => s.sim.energy);
  const history = useApp((s) => s.sim.history);
  const simT = useApp((s) => s.sim.t);
  const power = useApp((s) => s.sim.plant.powerKw);
  const cfg = useApp((s) => s.cfg);

  const pct = savingsPercent(energy.baselineKwh, energy.smartKwh);
  const hours = simT / 3600;
  const annual = projectAnnual(energy.baselineKwh, energy.smartKwh, hours, cfg.annualOperatingHours, cfg.tariffJodPerKwh, cfg.emissionFactorKgPerKwh);
  const extraCapex = cfg.capexSmartJod - cfg.capexBaselineJod;
  const extraMaint = cfg.maintSmartJodPerYear - cfg.maintBaselineJodPerYear;
  const netAnnual = annual ? annual.savedCost - extraMaint : null;
  const payback = netAnnual === null ? null : simplePaybackYears(extraCapex, netAnnual);
  const lcc = annual
    ? {
        base: lifeCycleCost(cfg.capexBaselineJod, annual.baselineCost, cfg.maintBaselineJodPerYear, cfg.lifecycleYears),
        smart: lifeCycleCost(cfg.capexSmartJod, annual.smartCost, cfg.maintSmartJodPerYear, cfg.lifecycleYears),
      }
    : null;
  const unmetShare = simT > 0 ? energy.unmetSeconds / simT : 0;

  const series = useMemo(() => {
    const times = history.map((h) => h.t);
    return {
      times,
      power: [
        { key: 'smart', label: t('energySmart'), color: 'var(--series-1)', values: history.map((h) => h.powerKw) },
        { key: 'base', label: t('energyBase'), color: 'var(--series-3)', dash: '4 3', values: history.map((h) => h.baselinePowerKw) },
      ],
      energy: [
        { key: 'smart', label: t('energySmart'), color: 'var(--series-1)', values: history.map((h) => h.energyKwh) },
        { key: 'base', label: t('energyBase'), color: 'var(--series-3)', dash: '4 3', values: history.map((h) => h.baselineKwh) },
      ],
    };
  }, [history, t]);

  const diffLabel = pct === null ? t('undetermined') : pct >= 0 ? t('saved') : t('moreUsed');

  return (
    <div className="page" data-testid="view-energy">
      <div className="grid-4">
        <Stat label={t('energySmart')} value={fmt(energy.smartKwh, 3)} unit="kWh" sub={`${t('kpi.power')}: ${fmt(power, 2)} kW`} testId="energy-smart" />
        <Stat label={t('energyBase')} value={fmt(energy.baselineKwh, 3)} unit="kWh" sub={`${fmt(energy.baselinePowerKw, 2)} kW @ ${fmt(cfg.baselineSpeedPct, 0)} %`} testId="energy-base" />
        <Stat
          label={t('savings')}
          value={pct === null ? '—' : fmt(Math.abs(pct), 1)}
          unit={pct === null ? undefined : '%'}
          sub={`${diffLabel} · ${t('simTime')} ${fmtDuration(simT)}`}
          tone={pct === null ? undefined : pct >= 0 ? 'positive' : 'negative'}
          testId="energy-savings"
        />
        <Stat
          label={t('cost')}
          value={fmtMoney(energy.smartKwh * cfg.tariffJodPerKwh, 3)}
          unit="JOD"
          sub={`${t('baseline')}: ${fmtMoney(energy.baselineKwh * cfg.tariffJodPerKwh, 3)} JOD`}
        />
      </div>

      {unmetShare > 0.05 && (
        <p className="callout callout-warning" role="note" data-testid="energy-unmet">
          {t('unmetWarn')} <Num>({fmt(unmetShare * 100, 0)} %)</Num>
        </p>
      )}

      <div className="grid-2">
        <Panel title={t('trend.power')}>
          <TrendChart title={t('trend.power')} times={series.times} series={series.power} yMin={0} decimals={2} height={190} />
        </Panel>
        <Panel title={`${t('kpi.energy')} (kWh)`}>
          <TrendChart title={`${t('kpi.energy')} (kWh)`} times={series.times} series={series.energy} yMin={0} decimals={3} height={190} />
        </Panel>
      </div>

      <div className="grid-2">
        <Panel title={t('annual')} note={t('annualNote')}>
          {annual ? (
            <div data-testid="annual">
              <div className="result">
                <span>{t('energyBase')}</span>
                <span>
                  <Num>{fmtMoney(annual.baselineKwh, 0)}</Num> <span className="result-unit">kWh/yr</span>
                </span>
              </div>
              <div className="result">
                <span>{t('energySmart')}</span>
                <span>
                  <Num>{fmtMoney(annual.smartKwh, 0)}</Num> <span className="result-unit">kWh/yr</span>
                </span>
              </div>
              <div className="result">
                <span>{t('savings')}</span>
                <span>
                  <Num>{fmtMoney(annual.savedKwh, 0)}</Num> <span className="result-unit">kWh/yr</span>
                </span>
              </div>
              <div className="result">
                <span>{t('cost')}</span>
                <span>
                  <Num>{fmtMoney(annual.savedCost, 0)}</Num> <span className="result-unit">JOD/yr</span>
                </span>
              </div>
              <div className="result">
                <span>{t('carbon')}</span>
                {annual.savedCo2Kg === null ? (
                  <span className="result-unit">{t('carbonOff')}</span>
                ) : (
                  <span>
                    <Num>{fmtMoney(annual.savedCo2Kg, 0)}</Num> <span className="result-unit">kg CO₂/yr</span>
                  </span>
                )}
              </div>
              <p className="formula">{`annual kWh = simulated kWh × (${fmt(cfg.annualOperatingHours, 0)} h ÷ ${fmt(hours, 3)} h simulated)`}</p>
            </div>
          ) : (
            <p className="empty">{t('undetermined')}</p>
          )}
        </Panel>

        <Panel title={`${t('payback')} · ${t('lifecycle')}`}>
          <div className="result" data-testid="payback">
            <span>{t('payback')}</span>
            {payback === null ? (
              <span className="result-unit">{annual ? t('noPayback') : t('undetermined')}</span>
            ) : (
              <span>
                <Num>{fmt(payback, 1)}</Num> <span className="result-unit">yr</span>
              </span>
            )}
          </div>
          <p className="formula">{`payback = (${fmtMoney(cfg.capexSmartJod, 0)} − ${fmtMoney(cfg.capexBaselineJod, 0)}) JOD ÷ (${netAnnual === null ? '—' : fmtMoney(netAnnual, 0)} JOD/yr net saving)`}</p>
          {lcc && (
            <>
              <Bar label={t('energyBase')} value={lcc.base} max={Math.max(lcc.base, lcc.smart)} />
              <Bar label={t('energySmart')} value={lcc.smart} max={Math.max(lcc.base, lcc.smart)} accent />
              <p className="formula">{`LCC = capital + ${fmt(cfg.lifecycleYears, 0)} yr × (annual energy cost + annual maintenance)   [JOD, undiscounted]`}</p>
            </>
          )}
        </Panel>
      </div>

      <Panel title={t('economics')} actions={<span className="tag">{t('prov.assumed')}</span>}>
        <div className="param-grid">
          {ECON_KEYS.map((key) => (
            <ParamField key={key} paramKey={key} />
          ))}
        </div>
      </Panel>

      <div className="grid-2">
        <p className="callout">{t('affinityNote')}</p>
        <p className="callout callout-warning">{t('sourceClaim')}</p>
      </div>
      <p className="callout">{t('constraintNote')}</p>
    </div>
  );
}
