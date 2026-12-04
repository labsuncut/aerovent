# Decision Log — aerovent

Significant technical and product decisions, newest first.
Format: **what** we decided, **why**, and **what we gave up**.

---

## 2026-12-04 — MATLAB port of the engine, checked against a golden reference
- **Decision:** Keep the web application in TypeScript and add a MATLAB port of the engineering engine in `matlab/` (parameters, formulas, plant, sensors, controller, alarms, energy). `aerovent_check.m` compares MATLAB with numbers the TypeScript engine writes to `matlab/aerovent_reference.csv`; a Vitest test fails if that file drifts from the engine.
- **Why:** A reviewer wants to run and check the calculations in MATLAB, which cannot run TypeScript. A golden reference lets MATLAB do the checking without trusting either copy by eye.
- **Gave up:** A single source of truth: the model now exists twice and both copies must be changed together. The user interface, alarm log records, reason texts and remaining-filter-life estimate are not ported.

## 2026-12-04 — Public repo, deployed on GitHub Pages
- **Decision:** Repository made public and deployed as a static site through a GitHub Actions workflow on every push to `main`. Vite `base: './'` so assets resolve under `/aerovent/`.
- **Why:** Weezy wanted a link a friend can open with nothing to install. Pages is free for public repos and needs no extra account.
- **Gave up:** Privacy of the code. Commit emails were switched to the GitHub noreply address first.

## 2026-12-04 — Registers kept in English
- **Decision:** The interface is bilingual (English / Arabic, RTL). The Workbench registers and Limitations page stay in English, with a notice in Arabic mode.
- **Why:** They are long reference texts; a careless translation of engineering caveats is worse than none.
- **Gave up:** Full Arabic coverage. Listed as a next step.

## 2026-12-04 — Conservative reading of source contradictions
- **Decision:** Where the source document contradicts itself, the simulator takes the conservative option and records the conflict (register IDs D-01 … D-08).
  Idle behaviour = reduced ventilation with a floor, never stop. Energy saving = calculated, never forced to 40 %. Budget and schedule = shown as given, all variants.
- **Why:** The directive forbids fabricated results. Hiding a contradiction would be a fabrication.
- **Gave up:** A single tidy number for savings, budget and duration.

## 2026-12-04 — Hood airflow is additional to general exhaust
- **Decision:** 1,200 m³/h is general room exhaust. The hood (0.8 m × 0.15 m × 2.0 m/s = 864 m³/h) is a separate branch. ACH counts general airflow only.
- **Why:** The source gives no hood area and does not say whether 1,200 m³/h includes the hood. Separate branches avoid double counting. Hood depth is an assumption and is labelled as one.
- **Gave up:** Nothing from the source; this fills a gap.

## 2026-12-04 — Controller design
- **Decision:** Eleven-state supervisory machine with extraction proving, purge, latching critical alarms, and a manual input that can only add ventilation.
- **Why:** Required by the directive: safety before energy, acknowledge ≠ clear, no bypass.
- **Gave up:** Simpler threshold logic. The controller is a teaching model with no safety integrity.

## 2026-12-04 — Deterministic fixed-step engine
- **Decision:** Pure `stepSimulation(state, config)` at a fixed 0.5 s step; seeded RNG stored in state; UI speed changes steps per frame, not the step size.
- **Why:** Same inputs give the same run, so scenarios are repeatable and testable.
- **Gave up:** Variable-step accuracy. Not needed for lumped models with exact exponential updates.

## 2026-12-04 — Stack: Vite + React + strict TypeScript, no UI/chart/3D libraries
- **Decision:** Hand-written SVG for trends and the isometric laboratory; plain CSS tokens; a 100-line store instead of a state library.
- **Why:** The directive allowed "Three.js or interactive SVG". SVG is accessible (keyboard, labels), small (142 kB gzip total) and enough for a labelled, illustrative airflow. Fewer dependencies to keep current.
- **Gave up:** True 3D camera orbit; ready-made chart features (tooltips, zoom).

## 2026-12-04 — Project created
- **Decision:** Scaffolded from the Developer toolkit base template.
- **Why:** Consistent structure, secret protection, and context files from day one.
