function P = aerovent_physics()
%AEROVENT_PHYSICS Engineering formulas of the AEROVENT simulator.
%
%   P = aerovent_physics() returns a struct of function handles. Example:
%
%       P   = aerovent_physics();
%       cfg = aerovent_config();
%       Q   = P.requiredGeneralAirflow(100, 12)      % 1200 m3/h
%       f   = P.solveFlows(0.8, 1, [0 0 0 0], cfg)   % fan operating point
%
%   MATLAB port of src/engineering/{airflow,pressure,contaminant,filtration,
%   energy,rng}.ts of the web application. Where the application returns
%   "null" (not determinable), these functions return NaN.
%
%   Idealised, illustrative models. Not validated against a real installation.

P.clamp                     = @clamp;
P.approach                  = @approach;
% airflow
P.requiredGeneralAirflow    = @requiredGeneralAirflow;
P.actualAch                 = @actualAch;
P.hoodOpeningArea           = @hoodOpeningArea;
P.hoodAirflow               = @hoodAirflow;
P.hoodFaceVelocity          = @hoodFaceVelocity;
P.designAirflows            = @designAirflows;
P.filterResistanceMultiplier = @filterResistanceMultiplier;
P.loadingFromMultiplier     = @loadingFromMultiplier;
P.relativeSystemResistance  = @relativeSystemResistance;
P.solveFlows                = @solveFlows;
P.totalFlowForGeneral       = @totalFlowForGeneral;
% pressure
P.roomPressureFromImbalance = @roomPressureFromImbalance;
P.pressureInRange           = @pressureInRange;
% contaminant and temperature
P.stepWellMixed             = @stepWellMixed;
P.captureEfficiency         = @captureEfficiency;
P.stepTemperature           = @stepTemperature;
% filtration
P.advanceLoading            = @advanceLoading;
P.maintenanceDue            = @maintenanceDue;
P.estimateLoadingFromDp     = @estimateLoadingFromDp;
P.remainingHoursEstimate    = @remainingHoursEstimate;
% energy and economics
P.affinityPowerKw           = @affinityPowerKw;
P.savingsPercent            = @savingsPercent;
P.projectAnnual             = @projectAnnual;
P.simplePaybackYears        = @simplePaybackYears;
P.lifeCycleCost             = @lifeCycleCost;
% seeded random numbers (sensor noise)
P.nextRandom                = @nextRandom;
P.nextNoise                 = @nextNoise;
end

% =========================================================================
% Helpers
% =========================================================================

function y = clamp(x, lo, hi)
y = min(hi, max(lo, x));
end

function y = approach(current, target, maxDelta)
% Move current toward target by at most maxDelta (never overshoots).
if current < target
    y = min(target, current + maxDelta);
else
    y = max(target, current - maxDelta);
end
end

function requireFinite(x, name)
if ~(isnumeric(x) && isscalar(x) && isfinite(x))
    error('AEROVENT:input', '%s must be a finite number', name);
end
end

function requirePositive(x, name)
requireFinite(x, name);
if x <= 0
    error('AEROVENT:input', '%s must be greater than zero', name);
end
end

function requireNonNegative(x, name)
requireFinite(x, name);
if x < 0
    error('AEROVENT:input', '%s must not be negative', name);
end
end

% =========================================================================
% Airflow
% =========================================================================

function q = requiredGeneralAirflow(roomVolumeM3, ach)
% Q_general [m3/h] = V [m3] x ACH [1/h]
requirePositive(roomVolumeM3, 'Room volume');
requireNonNegative(ach, 'Air change rate');
q = roomVolumeM3 * ach;
end

function ach = actualAch(generalAirflowM3h, roomVolumeM3)
% ACH_actual [1/h] = Q_general [m3/h] / V [m3]
requirePositive(roomVolumeM3, 'Room volume');
requireNonNegative(generalAirflowM3h, 'Airflow');
ach = generalAirflowM3h / roomVolumeM3;
end

function a = hoodOpeningArea(widthM, depthM)
% Hood opening area [m2] = width x depth. Depth is an assumption.
requirePositive(widthM, 'Hood width');
requirePositive(depthM, 'Hood depth');
a = widthM * depthM;
end

function q = hoodAirflow(faceVelocityMs, openingAreaM2)
% Q_hood [m3/h] = face velocity [m/s] x area [m2] x 3600 [s/h]
requireNonNegative(faceVelocityMs, 'Face velocity');
requirePositive(openingAreaM2, 'Opening area');
q = faceVelocityMs * openingAreaM2 * 3600;
end

function v = hoodFaceVelocity(hoodAirflowM3h, openingAreaM2)
% Face velocity [m/s] = Q [m3/h] / (area [m2] x 3600)
requireNonNegative(hoodAirflowM3h, 'Hood airflow');
requirePositive(openingAreaM2, 'Opening area');
v = hoodAirflowM3h / (openingAreaM2 * 3600);
end

function d = designAirflows(cfg)
% Design airflows: general, hood and their (non-double-counted) sum.
d.hoodArea = hoodOpeningArea(cfg.hoodWidthM, cfg.hoodDepthM);
d.general  = requiredGeneralAirflow(cfg.roomVolumeM3, cfg.achTarget);
d.hood     = hoodAirflow(cfg.hoodVelocityTarget, d.hoodArea);
d.combined = d.general + d.hood;
end

function m = filterResistanceMultiplier(loading, cfg)
% Filter resistance vs clean, for loading fraction 0..1 (assumed quadratic).
if nargin < 2
    k = 3;
else
    k = cfg.filterLoadingK;
end
l = clamp(loading, 0, 1);
m = 1 + k * l * l;
end

function l = loadingFromMultiplier(multiplier, cfg)
% Inverse of filterResistanceMultiplier.
if nargin < 2
    k = 3;
else
    k = cfg.filterLoadingK;
end
if ~isfinite(multiplier) || multiplier <= 1
    l = 0;
else
    l = clamp(sqrt((multiplier - 1) / k), 0, 1);
end
end

function r = relativeSystemResistance(res, cfg)
% System resistance relative to the clean design system (1.0 = clean).
%   res = [prefilterLoading, hepaLoading, carbonLoading, ductObstruction]
if nargin < 2
    cfg = aerovent_config();
end
openFrac = 1 - clamp(res(4), 0, 0.95);
r = cfg.shareDuct / (openFrac * openFrac) ...
    + cfg.sharePrefilter * filterResistanceMultiplier(res(1), cfg) ...
    + cfg.shareCarbon    * filterResistanceMultiplier(res(3), cfg) ...
    + cfg.shareHepa      * filterResistanceMultiplier(res(2), cfg);
end

function f = solveFlows(speedRatio, levDamper, res, cfg)
% Operating point of an idealised parabolic fan curve on a quadratic system curve.
%   fan:    dP = P0*s^2 - (P0 - Pd)*q^2      (q = Q/Q_rated, s = speed ratio)
%   system: dP = Pd*r*q^2                    (r = relative resistance)
%   =>      q  = s*sqrt(P0 / ((P0 - Pd) + Pd*r))
% Total flow is split between the general branch and the hood branch in
% proportion to their design flows and the hood damper position, so the two
% branch flows always sum to the total (no double counting).
%   res = [prefilterLoading, hepaLoading, carbonLoading, ductObstruction]
s  = clamp(speedRatio, 0, 1);
d  = clamp(levDamper, 0, 1);
r  = relativeSystemResistance(res, cfg);
p0 = cfg.fanShutoffPa;
pd = cfg.fanDesignPa;
q  = s * sqrt(p0 / (p0 - pd + pd * r));
qTotal = q * cfg.fanRatedFlowM3h;
design = designAirflows(cfg);
wG = design.general;
wL = design.hood * d;
if wG + wL > 0
    qLev = (qTotal * wL) / (wG + wL);
else
    qLev = 0;
end
base = pd * q * q;
f.qTotalM3h    = qTotal;
f.qGeneralM3h  = qTotal - qLev;
f.qLevM3h      = qLev;
f.hoodVelocity = hoodFaceVelocity(qLev, design.hoodArea);
f.dpPre    = base * cfg.sharePrefilter * filterResistanceMultiplier(res(1), cfg);
f.dpCarbon = base * cfg.shareCarbon    * filterResistanceMultiplier(res(3), cfg);
f.dpHepa   = base * cfg.shareHepa      * filterResistanceMultiplier(res(2), cfg);
end

function q = totalFlowForGeneral(generalSetpointM3h, levDamper, cfg)
% Total fan flow so that the general branch receives generalSetpoint.
design = designAirflows(cfg);
if design.general <= 0
    q = 0;
else
    q = (generalSetpointM3h * (design.general + design.hood * clamp(levDamper, 0, 1))) / design.general;
end
end

% =========================================================================
% Room pressure
% =========================================================================

function dp = roomPressureFromImbalance(exhaustM3h, supplyM3h, leakCoeff, leakExp)
% Quasi-steady room differential pressure from the supply/exhaust imbalance.
% The imbalance is made up through envelope leakage Q_leak = C*|dP|^n, so
%   dP = -sign(Q_exh - Q_sup) * (|Q_exh - Q_sup| / C)^(1/n)
% Negative result = room below surroundings (containment direction).
requireFinite(exhaustM3h, 'Exhaust airflow');
requireFinite(supplyM3h, 'Supply airflow');
requirePositive(leakCoeff, 'Leakage coefficient');
requirePositive(leakExp, 'Leakage exponent');
imbalance = exhaustM3h - supplyM3h;
if imbalance == 0
    dp = 0;
    return
end
magnitude = (abs(imbalance) / leakCoeff) ^ (1 / leakExp);
if imbalance > 0
    dp = -magnitude;
else
    dp = magnitude;
end
end

function tf = pressureInRange(pressurePa, minPa, maxPa)
% True when the pressure lies inside the stated range, limits included.
tf = isfinite(pressurePa) && pressurePa >= minPa && pressurePa <= maxPa;
end

% =========================================================================
% Contaminant and temperature
% =========================================================================

function c = stepWellMixed(concentration, sourceToRoomPerH, removalFlowM3h, firstOrderLossPerH, volumeM3, dtHours)
% Well-mixed single-zone mass balance, solved exactly over one step:
%   V*dC/dt = S - (Q + k*V)*C
%   C(t+dt) = C_ss + (C - C_ss)*exp(-lambda*dt), lambda = (Q + k*V)/V, C_ss = S/(Q + k*V)
% Units: C [unit/m3], S [unit/h], Q [m3/h], k [1/h], V [m3], dt [h].
requirePositive(volumeM3, 'Room volume');
requireNonNegative(dtHours, 'Timestep');
if isfinite(concentration)
    c0 = max(0, concentration);
else
    c0 = 0;
end
s = max(0, sourceToRoomPerH);
sink = max(0, removalFlowM3h) + max(0, firstOrderLossPerH) * volumeM3;
if sink <= 1e-12
    c = c0 + (s * dtHours) / volumeM3;
    return
end
steady = s / sink;
lambda = sink / volumeM3;
c = max(0, steady + (c0 - steady) * exp(-lambda * dtHours));
end

function eta = captureEfficiency(faceVelocity, targetVelocity, maxEfficiency)
% Illustrative hood capture efficiency vs face velocity. Not a validated hood model.
if ~(targetVelocity > 0) || ~(faceVelocity > 0)
    eta = 0;
    return
end
ratio = clamp(faceVelocity / targetVelocity, 0, 1);
eta = clamp(maxEfficiency, 0, 1) * ratio ^ 1.5;
end

function T = stepTemperature(tempC, heatKw, exhaustFlowM3h, supplyTempC, ambientTempC, uaKwPerK, volumeM3, thermalMassMult, dtHours)
% Lumped room air temperature step.
%   C*dT/dt = H - Q*rho*cp*(T - T_supply) - UA*(T - T_ambient)
requirePositive(volumeM3, 'Room volume');
airHeat = (1.2 * 1.005) / 3600;   % kWh per m3 per K
capacity = volumeM3 * airHeat * max(1, thermalMassMult);
ventLoss = max(0, exhaustFlowM3h) * airHeat;   % kW per K
totalLoss = ventLoss + max(0, uaKwPerK);
if totalLoss <= 1e-12
    T = tempC + (heatKw * dtHours) / capacity;
    return
end
steady = (heatKw + ventLoss * supplyTempC + uaKwPerK * ambientTempC) / totalLoss;
next = steady + (tempC - steady) * exp((-totalLoss / capacity) * dtHours);
T = clamp(next, -40, 120);
end

% =========================================================================
% Filtration
% =========================================================================

function l = advanceLoading(loading, massMg, capacityG)
% New loading fraction after collecting massMg on a filter of capacityG.
requirePositive(capacityG, 'Filter capacity');
requireNonNegative(massMg, 'Collected mass');
l = clamp(loading + massMg / (capacityG * 1000), 0, 1);
end

function tf = maintenanceDue(loadingFraction, thresholdPct)
% Maintenance notification is due at or above the threshold.
tf = isfinite(loadingFraction) && loadingFraction * 100 >= thresholdPct - 1e-9;
end

function l = estimateLoadingFromDp(dpPa, totalFlowM3h, stage, cfg)
% Estimate particulate loading from measured pressure drop and total flow.
% stage = 'prefilter' or 'hepa'. Returns NaN when not determinable.
l = NaN;
if ~isfinite(dpPa) || ~isfinite(totalFlowM3h)
    return
end
q = totalFlowM3h / cfg.fanRatedFlowM3h;
if q < 0.15
    return
end
if strcmp(stage, 'prefilter')
    share = cfg.sharePrefilter;
else
    share = cfg.shareHepa;
end
cleanDp = cfg.fanDesignPa * share * q * q;
l = loadingFromMultiplier(dpPa / cleanDp, cfg);
end

function h = remainingHoursEstimate(loading, ratePerHour, thresholdPct)
% Model estimate of hours until the threshold is reached. NaN = not determinable.
if ~isfinite(ratePerHour) || ratePerHour <= 1e-9
    h = NaN;
    return
end
remaining = thresholdPct / 100 - loading;
if remaining <= 0
    h = 0;
else
    h = remaining / ratePerHour;
end
end

% =========================================================================
% Energy and economics
% =========================================================================

function p = affinityPowerKw(ratedPowerKw, speedRatio)
% Idealised fan affinity law: P = P_rated x (speed ratio)^3.
requireNonNegative(ratedPowerKw, 'Rated power');
if isfinite(speedRatio)
    s = clamp(speedRatio, 0, 1);
else
    s = 0;
end
p = ratedPowerKw * s * s * s;
end

function pct = savingsPercent(baselineKwh, simulatedKwh)
% Savings % = (baseline - simulated) / baseline x 100. NaN when baseline is zero.
if ~isfinite(baselineKwh) || ~isfinite(simulatedKwh) || baselineKwh <= 0
    pct = NaN;
else
    pct = ((baselineKwh - simulatedKwh) / baselineKwh) * 100;
end
end

function a = projectAnnual(baselineKwh, smartKwh, simulatedHours, annualHours, tariffPerKwh, emissionFactorKgPerKwh)
% Projects the simulated average powers over annualHours.
% Assumes the simulated duty profile repeats unchanged. Returns [] with no simulated time.
a = [];
if ~(simulatedHours > 0) || ~(annualHours > 0)
    return
end
scale = annualHours / simulatedHours;
b = baselineKwh * scale;
s = smartKwh * scale;
a.baselineKwh  = b;
a.smartKwh     = s;
a.savedKwh     = b - s;
a.baselineCost = b * tariffPerKwh;
a.smartCost    = s * tariffPerKwh;
a.savedCost    = (b - s) * tariffPerKwh;
if emissionFactorKgPerKwh > 0
    a.savedCo2Kg = (b - s) * emissionFactorKgPerKwh;
else
    a.savedCo2Kg = NaN;   % emission factor not entered
end
end

function y = simplePaybackYears(extraCapex, netAnnualSaving)
% Simple payback [years] = extra capital / net annual saving.
% NaN when there is no positive net annual saving.
if ~isfinite(extraCapex) || ~isfinite(netAnnualSaving) || netAnnualSaving <= 0
    y = NaN;
elseif extraCapex <= 0
    y = 0;
else
    y = extraCapex / netAnnualSaving;
end
end

function c = lifeCycleCost(capex, annualEnergyCost, annualMaintenance, years)
% Undiscounted life-cycle cost = capital + years x (annual energy cost + annual maintenance).
requireNonNegative(capex, 'Capital cost');
requireNonNegative(annualEnergyCost, 'Annual energy cost');
requireNonNegative(annualMaintenance, 'Annual maintenance');
requirePositive(years, 'Life-cycle period');
c = capex + years * (annualEnergyCost + annualMaintenance);
end

% =========================================================================
% Seeded random numbers (mulberry32), bit-exact with the web application
% =========================================================================

function [value, seed] = nextRandom(seed)
% Uniform random number in [0,1). The seed is an unsigned 32-bit integer held in a double.
seed = mod(seed + 1831565813, 4294967296);                 % + 0x6D2B79F5
t = seed;
t = imul32(bitxor(t, floor(t / 32768)), bitor(t, 1));       % t ^ (t >>> 15), t | 1
u = imul32(bitxor(t, floor(t / 128)), bitor(t, 61));        % t ^ (t >>> 7),  t | 61
t = bitxor(t, mod(t + u, 4294967296));
value = bitxor(t, floor(t / 16384)) / 4294967296;           % t ^ (t >>> 14)
end

function [value, seed] = nextNoise(seed)
% Approximately standard-normal sample (sum of three uniforms, bounded to +/-3).
[a, seed] = nextRandom(seed);
[b, seed] = nextRandom(seed);
[c, seed] = nextRandom(seed);
value = (a + b + c - 1.5) * 2;
end

function p = imul32(a, b)
% Low 32 bits of a*b for unsigned 32-bit integers held in doubles (exact).
al = mod(a, 65536);
ah = floor(a / 65536);
bl = mod(b, 65536);
bh = floor(b / 65536);
p = mod(mod(ah * bl + al * bh, 65536) * 65536 + al * bl, 4294967296);
end
