# AEROVENT — MATLAB port of the engineering engine

The web application is written in TypeScript, which MATLAB cannot run. This folder holds the
same engineering model written in MATLAB, so the calculations can be run and checked in MATLAB.

Educational simulator only. It is not connected to equipment, is not a safety controller and
makes no compliance claim. All numbers are simulated, not measured.

## Files

| File | What it is |
| --- | --- |
| `aerovent_config.m` | Every model parameter with unit and provenance (source / proposed / assumed) |
| `aerovent_physics.m` | The formulas: airflow, fan operating point, room pressure, dust and temperature balance, filter loading, fan power, energy economics, seeded random numbers |
| `aerovent_engine.m` | The simulation engine, one 0.5 s step at a time: plant physics, sensors, 11-state controller, alarms, energy records |
| `aerovent_run.m` | Runs the engine through a scripted list of events and returns the results |
| `aerovent_live.m` | Live window: the simulation keeps running and you control it with buttons |
| `aerovent_3d.m` | Live 3D digital twin: rotate it with the mouse while it runs; spinning fan, air and dust particles, colour-coded hood, filters and state |
| `aerovent_designspace.m` | Runs the model 49 times and plots dust exposure vs hood velocity vs emission, and the fan power it costs, as 3D surfaces |
| `aerovent_demo.m` | Simulates one working day (07:00-17:00) and plots six panels |
| `aerovent_check.m` | Checks MATLAB against the web application and prints PASS / FAIL |
| `aerovent_reference.csv` | Numbers written by the web application's own engine for the check run |

## Run it in MATLAB Online

```matlab
unzip('https://github.com/labsuncut/aerovent/archive/refs/heads/main.zip')
cd aerovent-main/matlab
aerovent_check     % PASS / FAIL against the web application
aerovent_demo      % one working day, six graphs
aerovent_live      % live window with controls; close it to get >> back
aerovent_3d        % live 3D twin (drag to rotate); close it to get >> back
aerovent_designspace   % 49 simulations, 3D design-space surfaces
```

## What the check does

1. **Formulas** — 34 engineering formulas, each compared with the value the web application
   calculates for the same inputs.
2. **Random numbers** — the seeded sensor-noise generator, number for number.
3. **Simulation** — a 700 s scripted run (start-up, occupancy, crusher start, high dust, purge,
   fan failure, acknowledge, reset, standby), compared with `aerovent_reference.csv` every 2 s,
   once with ideal sensors and once with noisy sensors.

A PASS means MATLAB and the web application calculate the same numbers. It does not mean the
model matches a real laboratory.

## Use it yourself

```matlab
cfg = aerovent_config();
P   = aerovent_physics();

P.requiredGeneralAirflow(100, 12)            % 1200 m3/h
P.hoodAirflow(2.0, 0.8 * 0.15)               % 864 m3/h

cfg.achTarget = 10;                          % change any parameter
events = {8, 'occupants', 1; 25, 'crusherRequest', true; 200, 'crusherRequest', false};
out = aerovent_run(cfg, events, 400, true);  % 400 s, noisy sensors
plot(out.t, out.roomDp)
out.summary
```

`help aerovent_run` lists every event name.

## Not ported

The web screens (MATLAB has its own live window instead), the alarm log records and reason
texts, and the remaining-filter-life estimate. A value that is "not determinable" (`null` in the web application) is `NaN` here.

## Keeping the two in step

`aerovent_reference.csv` is written by `src/tests/matlabReference.test.ts`. That test fails if
the web engine changes without the reference being regenerated (`UPDATE_MATLAB_REF=1 npm test`).
After an engine change, apply the same change to the `.m` files and run `aerovent_check` again.
