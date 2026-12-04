function allPassed = aerovent_check()
%AEROVENT_CHECK Check the MATLAB port of AEROVENT against the web application.
%
%   Run:   aerovent_check
%
%   Three groups of checks, each printed as PASS or FAIL:
%     A. Formulas    - each engineering formula against the value the web
%                      application calculates for the same inputs.
%     B. Random      - the seeded sensor-noise generator, number for number.
%     C. Simulation  - a full 700 s scripted run (start-up, occupancy, crusher
%                      start, high dust, purge, fan failure, acknowledge, reset,
%                      standby) against aerovent_reference.csv, which the web
%                      application's own engine wrote for the same run.
%                      Done twice: ideal sensors and noisy sensors.
%
%   A PASS means MATLAB and the web application calculate the same numbers.
%   It does not mean the model matches a real laboratory: the model is an
%   educational simulation built on stated assumptions.

P   = aerovent_physics();
cfg = aerovent_config();
nPass = 0;
nFail = 0;

fprintf('\nAEROVENT - MATLAB check\n');
fprintf('=======================\n');

% ---- A. Formulas ---------------------------------------------------------
fprintf('\nA. Formulas (web application value vs MATLAB value)\n');
dirty = [0.6, 0.4, 0.2, 0.3];   % prefilter, HEPA, carbon loading, duct obstruction
clean = [0, 0, 0, 0];
f = P.solveFlows(0.8, 0.5, dirty, cfg);
fr = P.solveFlows(1, 1, clean, cfg);
a = P.projectAnnual(0.18, 0.148, 700 / 3600, 8760, 0.12, 0.5);
d = P.designAirflows(cfg);

formula = {
    'General airflow, 100 m3 x 12 ACH [m3/h]',      1200,              P.requiredGeneralAirflow(100, 12)
    'Actual ACH at 900 m3/h, 100 m3 [1/h]',         9,                 P.actualAch(900, 100)
    'Hood airflow, 2.0 m/s x 0.12 m2 [m3/h]',       864,               P.hoodAirflow(2.0, 0.8 * 0.15)
    'Hood face velocity at 500 m3/h [m/s]',         1.15740740740741,  P.hoodFaceVelocity(500, 0.12)
    'Design combined airflow [m3/h]',               2064,              d.combined
    'Filter resistance multiplier at 60 %',         2.08,              P.filterResistanceMultiplier(0.6)
    'Loading from multiplier 2.5',                  0.707106781186548, P.loadingFromMultiplier(2.5)
    'Relative system resistance (loaded)',          1.73275918367347,  P.relativeSystemResistance(dirty, cfg)
    'Total flow for 1200 m3/h general [m3/h]',      1632,              P.totalFlowForGeneral(1200, 0.5, cfg)
    'Fan operating point: total flow [m3/h]',       1836.00012182331,  f.qTotalM3h
    'Fan operating point: general flow [m3/h]',     1350.00008957597,  f.qGeneralM3h
    'Fan operating point: hood flow [m3/h]',        486.000032247348,  f.qLevM3h
    'Fan operating point: hood velocity [m/s]',     1.12500007464664,  f.hoodVelocity
    'Pre-filter pressure drop [Pa]',                71.5455572495640,  f.dpPre
    'Carbon filter pressure drop [Pa]',             57.7867962400325,  f.dpCarbon
    'HEPA filter pressure drop [Pa]',               157.812988779327,  f.dpHepa
    'Rated flow at 100 % speed, clean [m3/h]',      2800,              fr.qTotalM3h
    'Room pressure, exhaust > supply [Pa]',         -8.18493259099371, P.roomPressureFromImbalance(2064, 1864, 51, 0.65)
    'Room pressure, supply > exhaust [Pa]',         5.25777099297464,  P.roomPressureFromImbalance(1000, 1150, 51, 0.65)
    'Dust after one 0.5 s step [mg/m3]',            1.99663272354572,  P.stepWellMixed(2, 1800, 2064, 0.5, 100, 0.5 / 3600)
    'Dust after 1 h [mg/m3]',                       0.851466415137431, P.stepWellMixed(2, 1800, 2064, 0.5, 100, 1)
    'Hood capture efficiency at 1.5 m/s',           0.617043100196413, P.captureEfficiency(1.5, 2.0, 0.95)
    'Temperature after one 0.5 s step [degC]',      22.0035213396239,  P.stepTemperature(22, 1.6, 2064, 22, 24, 0.05, 100, 2, 0.5 / 3600)
    'Temperature after 2 h [degC]',                 24.2928355626681,  P.stepTemperature(22, 1.6, 2064, 22, 24, 0.05, 100, 2, 2)
    'Filter loading after 5 g on 2000 g',           0.1025,            P.advanceLoading(0.1, 5000, 2000)
    'Loading estimated from 120 Pa at 2000 m3/h',   0.804155872120988, P.estimateLoadingFromDp(120, 2000, 'prefilter', cfg)
    'Remaining hours to 85 %',                      45,                P.remainingHoursEstimate(0.4, 0.01, 85)
    'Fan power at 75 % speed [kW]',                 0.928125,          P.affinityPowerKw(2.2, 0.75)
    'Savings percent, 0.18 vs 0.148 kWh [%]',       17.7777777777778,  P.savingsPercent(0.18, 0.148)
    'Annual energy saved [kWh/yr]',                 1441.64571428571,  a.savedKwh
    'Annual cost saved [JOD/yr]',                   172.997485714286,  a.savedCost
    'Annual CO2 saved at 0.5 kg/kWh [kg/yr]',       720.822857142857,  a.savedCo2Kg
    'Simple payback [yr]',                          8.67553499132447,  P.simplePaybackYears(1500, 172.9)
    'Life-cycle cost [JOD]',                        18005,             P.lifeCycleCost(5500, 800.5, 450, 10)
    };
for i = 1:size(formula, 1)
    expected = formula{i, 2};
    actual = formula{i, 3};
    ok = abs(actual - expected) <= 1e-9 * max(1, abs(expected));
    [nPass, nFail] = report(ok, nPass, nFail, sprintf('%-46s app %-18.12g matlab %.12g', formula{i, 1}, expected, actual));
end

% "Not determinable" cases must give NaN, never a number.
ok = isnan(P.savingsPercent(0, 1)) && isnan(P.simplePaybackYears(1500, -5)) ...
    && isnan(P.estimateLoadingFromDp(50, 100, 'hepa', cfg)) && isnan(P.remainingHoursEstimate(0.4, 0, 85)) ...
    && isempty(P.projectAnnual(1, 1, 0, 8760, 0.12, 0));
[nPass, nFail] = report(ok, nPass, nFail, 'Undetermined results are NaN / empty, not a number');

% Invalid input must be rejected.
rejected = false;
try
    P.requiredGeneralAirflow(0, 12);
catch
    rejected = true;
end
[nPass, nFail] = report(rejected, nPass, nFail, 'Zero room volume is rejected with an error');

% ---- B. Random numbers ---------------------------------------------------
fprintf('\nB. Seeded random generator (sensor noise)\n');
expectedRandom = [0.48295319708995521, 0.63746761111542583, 0.34804145921953022, ...
    0.12135934224352241, 0.44345546979457140, 0.53560562990605831];
seed = cfg.seed;
actualRandom = zeros(1, 6);
for i = 1:6
    [actualRandom(i), seed] = P.nextRandom(seed);
end
ok = max(abs(actualRandom - expectedRandom)) < 1e-15 && seed == 2419721490;
[nPass, nFail] = report(ok, nPass, nFail, 'First 6 random numbers and the seed after them are identical');
[noiseValue, noiseSeed] = P.nextNoise(cfg.seed);
ok = abs(noiseValue - (-0.063075465150177479)) < 1e-14 && noiseSeed == 1219991347;
[nPass, nFail] = report(ok, nPass, nFail, 'First noise sample is identical');

% ---- C. Full simulation run ----------------------------------------------
% Same scripted run as src/tests/matlabReference.test.ts in the web application.
events = {
    8,   'occupants',         1
    25,  'crusherRequest',    true
    70,  'dustGenMultiplier', 8
    200, 'dustGenMultiplier', 1
    260, 'crusherRequest',    false
    420, 'fanFault',          true
    450, 'fanFault',          false
    500, 'ackAll',            []
    505, 'reset',             []
    560, 'occupants',         0
    };
runSeconds = 700;
sampleEverySteps = 4;   % the reference holds one row every 2 s

refFile = fullfile(fileparts(mfilename('fullpath')), 'aerovent_reference.csv');
if ~exist(refFile, 'file')
    error('AEROVENT:check', 'Reference file not found: %s', refFile);
end
ref = readmatrix(refFile, 'NumHeaderLines', 1);

% Reference column -> field of the aerovent_run output.
columns = {
    4,  'fanSpeed',       'Fan speed [-]'
    5,  'qTotal',         'Total airflow [m3/h]'
    6,  'qGeneral',       'General airflow [m3/h]'
    7,  'qLev',           'Hood airflow [m3/h]'
    8,  'qSupply',        'Supply airflow [m3/h]'
    9,  'roomDp',         'Room pressure [Pa]'
    10, 'hoodVel',        'Hood face velocity [m/s]'
    11, 'dust',           'Dust concentration [mg/m3]'
    12, 'voc',            'VOC index'
    13, 'temp',           'Room temperature [degC]'
    14, 'loadPre',        'Pre-filter loading [-]'
    15, 'loadHepa',       'HEPA loading [-]'
    16, 'carbonSat',      'Carbon saturation [-]'
    17, 'powerKw',        'Fan power [kW]'
    18, 'smartKwh',       'Smart system energy [kWh]'
    19, 'baselineKwh',    'Baseline energy [kWh]'
    20, 'speedCmd',       'Fan speed command [-]'
    3,  'mode',           'Operating state'
    21, 'permit',         'Crusher start permission'
    22, 'crusherRunning', 'Crusher running'
    23, 'activeAlarms',   'Number of active alarms'
    };

titles = {'ideal sensors (no noise)', 'noisy sensors (seeded noise)'};
for noise = 0:1
    fprintf('\nC%d. Simulation run, %d s, %s\n', noise + 1, runSeconds, titles{noise + 1});
    out = aerovent_run(cfg, events, runSeconds, noise == 1);
    r = ref(ref(:, 1) == noise, :);
    rows = sampleEverySteps:sampleEverySteps:numel(out.t);
    ok = numel(rows) == size(r, 1) && max(abs(out.t(rows) - r(:, 2))) < 1e-9;
    [nPass, nFail] = report(ok, nPass, nFail, sprintf('Time axis: %d samples', size(r, 1)));
    if ~ok
        continue
    end
    for i = 1:size(columns, 1)
        expected = r(:, columns{i, 1});
        series = out.(columns{i, 2});
        actual = series(rows);
        relErr = abs(actual - expected) ./ max(1, abs(expected));
        [worst, at] = max(relErr);
        ok = worst <= 1e-6;
        if ok
            detail = sprintf('%-30s largest difference %.2g', columns{i, 3}, worst);
        else
            first = find(relErr > 1e-6, 1);
            detail = sprintf('%-30s largest difference %.3g at t = %g s; first difference at t = %g s (app %.9g, matlab %.9g)', ...
                columns{i, 3}, worst, r(at, 2), r(first, 2), expected(first), actual(first));
        end
        [nPass, nFail] = report(ok, nPass, nFail, detail);
    end
    visited = unique(out.mode)';
    fprintf('      states visited: %s\n', strjoin(out.modeNames(visited), ', '));
    fprintf('      energy: smart %.4f kWh, baseline %.4f kWh, difference %.1f %% (result of this run)\n', ...
        out.summary.smartKwh, out.summary.baselineKwh, out.summary.savingsPercent);
end

% ---- Summary -------------------------------------------------------------
fprintf('\n=======================\n');
fprintf('SUMMARY: %d of %d checks passed, %d failed.\n', nPass, nPass + nFail, nFail);
if nFail == 0
    fprintf('RESULT: PASS - MATLAB reproduces the web application''s calculations.\n\n');
else
    fprintf('RESULT: FAIL - see the FAIL lines above.\n\n');
end
if nargout > 0
    allPassed = (nFail == 0);
end
end

function [nPass, nFail] = report(ok, nPass, nFail, text)
if ok
    nPass = nPass + 1;
    fprintf('  PASS  %s\n', text);
else
    nFail = nFail + 1;
    fprintf('  FAIL  %s\n', text);
end
end
