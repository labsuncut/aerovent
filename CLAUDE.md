# aerovent

AEROVENT — Smart Hybrid Ventilation System: industrial monitoring, control and engineering simulation platform.
An **educational simulator / conceptual digital twin** of an oil-shale sample-preparation laboratory ventilation system.
It is not connected to equipment, is not a safety controller and makes no compliance claim.

## Status
- Created: 2026-12-04
- Stage: idea → scaffolded → prototype → working → **deployed**

## Stack
- Vite 8 + React 19 + TypeScript (strict, `noUncheckedIndexedAccess`)
- Plain CSS design tokens (`src/styles.css`); hand-written SVG charts and isometric twin (no chart/3D library)
- Vitest (engine unit tests), Playwright with system Chrome (UI tests)
- No backend, no secrets, no network calls

## Commands
- Install: `npm install`
- Run: `npm run dev` → http://localhost:5183
- Unit tests: `npm test`
- UI tests: `npm run test:e2e` (starts the dev server itself; needs Google Chrome installed)
- Typecheck: `npm run typecheck`
- Build: `npm run build`
- Deploy: push to `main` → GitHub Actions (`.github/workflows/deploy.yml`) tests, builds and publishes to GitHub Pages: https://labsuncut.github.io/aerovent/

## Structure
- `src/types/` — shared domain types
- `src/configuration/defaults.ts` — every parameter with unit, limits and provenance (source / proposed / assumed)
- `src/configuration/registers.ts` — traceability matrix, assumptions, missing info, discrepancies, fishbone, risks, standards, limitations
- `src/engineering/` — pure functions: airflow, pressure, contaminant, filtration, energy, sensors, alarms, controller (11-state machine), simulation step, scenarios
- `src/state/store.ts` — single authoritative simulation state + actions (`useSyncExternalStore`)
- `src/components/` — `dashboard`, `laboratory` (digital twin), `controls` (scenario lab), `analytics` (energy), `monitoring` (maintenance), `alarms`, `workbench`, `common`
- `src/localization/` — English / Arabic strings; RTL handled in CSS with logical properties
- `src/tests/` — Vitest; `e2e/` — Playwright
- `matlab/` — MATLAB port of the engine (`aerovent_config`, `aerovent_physics`, `aerovent_engine` step-by-step, `aerovent_run` scripted), live window `aerovent_live.m`, 3D twin `aerovent_3d.m`, design-space study `aerovent_designspace.m`, working-day plot `aerovent_demo.m`, check script `aerovent_check.m`, and `aerovent_reference.csv` written by `src/tests/matlabReference.test.ts`

## Conventions
- Engineering code is pure and deterministic: fixed 0.5 s timestep, seeded RNG held in state. UI never computes physics.
- A sensor value that is invalid or stale is `null` everywhere. Never substitute a number.
- Every new parameter goes in `defaults.ts` with a provenance tag. Anything not in the source document is `assumed`.
- Never preset a result (e.g. energy saving). Results come from the model run.
- Do not add text that claims compliance with ASHRAE, OSHA, ATEX, ISO 14001, IP67 or IE3.
- Do not copy personal details from the source document into the app.
- An engine change must also be made in `matlab/*.m`; regenerate the reference with `UPDATE_MATLAB_REF=1 npm test` and re-run `aerovent_check` in MATLAB.
- Record significant technical decisions in `docs/DECISIONS.md`. Commit at each working milestone.

## Current focus / next steps
- [ ] Weezy review of the working build
- [ ] Translate the Workbench registers and Limitations page to Arabic (currently English with a notice)
- [ ] Replace placeholder economics (tariff, capital cost) with real figures if available
