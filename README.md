# AEROVENT

Smart Hybrid Ventilation System — industrial monitoring, control and engineering simulation platform.

**Educational simulation.** Not connected to any equipment. Not a certified safety controller. No compliance claim.
All values come from a simplified model with assumed inputs; see the Limitations page in the app.

Live: https://labsuncut.github.io/aerovent/

## Run

```bash
npm install
npm run dev      # http://localhost:5183
```

## Test

```bash
npm test         # engine unit tests (Vitest)
npm run test:e2e # UI tests (Playwright, uses installed Google Chrome)
npm run build    # typecheck + production build
```

## MATLAB

The engineering engine is also available as MATLAB code in [`matlab/`](matlab/README.md), with a check script that compares MATLAB against the web application.

```matlab
unzip('https://github.com/labsuncut/aerovent/archive/refs/heads/main.zip')
cd aerovent-main/matlab
aerovent_check
```

## What is inside

- **Overview** — operating mode with the controller's reason, isometric digital twin, 12 KPIs, trends, active alarms.
- **Scenario Lab** — 14 scripted scenarios with narration, manual demonstration inputs, sensor fault injection, state timeline.
- **Energy** — demand-responsive vs constant-speed baseline, annual projection, payback, life-cycle cost.
- **Maintenance** — filter loading, time-to-threshold estimate, fan, sensor availability, diagnostics.
- **Alarms** — full alarm history, filters, acknowledge / reset, CSV export (marked as simulated).
- **Workbench** — calculators, architecture, state machine, fishbone, risk register, traceability, assumptions and source discrepancies, project schedule.
- **Limitations** — what the model leaves out and what a real system needs.

English and Arabic (right-to-left). See `CLAUDE.md` for structure and `docs/DECISIONS.md` for design decisions.
