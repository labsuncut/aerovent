import { MODEL_LIMITS, SIM_VS_REAL, STANDARDS } from '../../configuration/registers';
import { useT } from '../../localization/i18n';
import { Panel } from '../common/ui';

export function LimitationsView() {
  const { t, lang } = useT();
  return (
    <div className="page" data-testid="view-limits" dir="ltr" lang="en">
      {lang === 'ar' && (
        <p className="callout" dir="rtl" lang="ar">
          {t('arabicDocsNote')}
        </p>
      )}
      <p className="callout callout-critical" data-testid="limits-statement">
        <strong>AEROVENT is an educational simulation.</strong> It is not connected to any equipment and cannot command any. It is not a certified safety controller, not a validated design tool and not evidence of
        performance. Every number on every screen comes from a simplified model with assumed inputs. Do not use it to design, commission, operate or approve a real ventilation system.
      </p>

      <div className="grid-2">
        <Panel title="What the model leaves out">
          <div className="table-wrap">
            <table>
              <tbody>
                {MODEL_LIMITS.map((row) => (
                  <tr key={row.topic}>
                    <th scope="row">{row.topic}</th>
                    <td>{row.text}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel title="Simulated testing is not commissioning">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>In this simulator</th>
                  <th>For a real installation</th>
                </tr>
              </thead>
              <tbody>
                {SIM_VS_REAL.map((row) => (
                  <tr key={row.simulated}>
                    <td>{row.simulated}</td>
                    <td>{row.real}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>

      <Panel
        title="Standards named in the source document"
        note="The source names these standards. Naming a standard does not show compliance. This application makes no compliance claim for itself or for the proposed installation."
      >
        <div className="table-wrap">
          <table data-testid="standards-table">
            <thead>
              <tr>
                <th>Standard</th>
                <th>How the source uses it</th>
                <th>What it means here</th>
              </tr>
            </thead>
            <tbody>
              {STANDARDS.map((row) => (
                <tr key={row.name}>
                  <th scope="row">{row.name}</th>
                  <td>{row.howSourceUsesIt}</td>
                  <td>{row.relevance}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="Before any of this becomes a real system">
        <div className="prose">
          <ul>
            <li>Hazard and exposure assessment for the actual materials, by a qualified person.</li>
            <li>Ventilation design to the codes that apply at the site, including hood design and duct static-pressure calculation.</li>
            <li>Fan, filter and sensor selection from manufacturer data.</li>
            <li>A hazardous-area study if combustible dust or vapour can be present.</li>
            <li>Interlocks designed and validated as safety functions, separate from energy optimisation.</li>
            <li>Commissioning with measured airflow, hood velocity, smoke visualisation and room pressure.</li>
            <li>Metered energy data before any savings figure is reported.</li>
          </ul>
        </div>
      </Panel>
    </div>
  );
}
