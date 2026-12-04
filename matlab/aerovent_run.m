function out = aerovent_run(cfg, events, seconds, noiseEnabled)
%AEROVENT_RUN Run the AEROVENT ventilation simulation.
%
%   out = aerovent_run(cfg, events, seconds, noiseEnabled)
%
%   cfg          configuration struct from aerovent_config()
%   events       N-by-3 cell array {time_s, name, value}: what happens and when.
%                  Inputs:   'occupants' (0..20), 'crusherRequest' (true/false),
%                            'dustGenMultiplier', 'extraHeatKw', 'filterLoadAccel',
%                            'ductObstruction' (0..0.95), 'supplyBiasM3h',
%                            'doorOpen', 'fanFault', 'emergency' (true/false),
%                            'manualMinSpeedPct' (0..100)
%                  Commands: 'ackAll' (value []), 'reset' (value []),
%                            'replaceFilter' ('prefilter' | 'hepa' | 'carbon'),
%                            'preloadFilters' (fraction 0..1),
%                            'sensorFault' ({sensorName, 'ok' | 'frozen' | 'failed'})
%                Use cell(0,3) for no events.
%   seconds      simulated duration [s]
%   noiseEnabled true = seeded sensor noise, false = ideal sensors (default true)
%
%   out is a struct of time series (one value per 0.5 s step) plus a summary.
%   out.mode holds an index into out.modeNames.
%
%   MATLAB port of src/engineering/{simulation,controller,alarms,sensors,
%   measurements}.ts of the web application. Same fixed 0.5 s timestep, same
%   order of calculation: events -> plant physics -> sensors -> controller and
%   alarms -> energy records. A sensor value that is not trustworthy is NaN.
%
%   Not ported: user interface, alarm log records and reason texts, the
%   remaining-filter-life estimate.
%
%   Educational simulator only. It is not connected to equipment and is not
%   a safety controller.

if nargin < 4
    noiseEnabled = true;
end
if nargin < 2 || isempty(events)
    events = cell(0, 3);
end

P   = aerovent_physics();
K   = constants();
dt  = cfg.dtS;
dtH = dt / 3600;
nSteps = round(seconds / dt);

% Sort events by time (stable: same-time events keep their listed order).
if size(events, 1) > 1
    [~, order] = sort(cell2mat(events(:, 1)));
    events = events(order, :);
end
cursor = 1;

% ---- Initial state -------------------------------------------------------
U = defaultInputs(noiseEnabled, K);

pl.fanSpeed   = 0;
pl.levDamper  = 0;
pl.qSupply    = 0;
pl.dust       = 0;
pl.voc        = 0;
pl.temp       = cfg.tempSupplyC;
pl.loadPre    = 0.10;
pl.loadHepa   = 0.05;
pl.loadCarbon = 0.02;
pl.carbonSat  = 0.10;

sens.value     = [0, 0, 0, cfg.tempSupplyC, 0, 0, 0, 0, 0, 0, 0];
sens.quality   = zeros(1, K.nSensors);   % 0 good, 1 stale, 2 bad
sens.updatedAt = zeros(1, K.nSensors);

C = initialControl(cfg, P, K);
A = emptyAlarms(K);

t = 0;
seed = cfg.seed;
smartKwh = 0;
baselineKwh = 0;
unmetSeconds = 0;
fanRunHours = 0;
baselinePowerKw = P.affinityPowerKw(cfg.fanRatedPowerKw, cfg.baselineSpeedPct / 100);

% ---- Output arrays -------------------------------------------------------
z = zeros(nSteps, 1);
out.t = z; out.mode = z; out.fanSpeed = z; out.speedCmd = z;
out.qTotal = z; out.qGeneral = z; out.qLev = z; out.qSupply = z; out.ach = z;
out.roomDp = z; out.hoodVel = z; out.captureEff = z;
out.dust = z; out.voc = z; out.temp = z;
out.loadPre = z; out.loadHepa = z; out.loadCarbon = z; out.carbonSat = z;
out.dpPre = z; out.dpCarbon = z; out.dpHepa = z;
out.powerKw = z; out.baselinePowerKw = z; out.smartKwh = z; out.baselineKwh = z;
out.permit = z; out.crusherRunning = z; out.activeAlarms = z;

% ---- Time loop -----------------------------------------------------------
for k = 1:nSteps
    reset = false;

    % 1. Events that are due.
    while cursor <= size(events, 1) && events{cursor, 1} <= t
        name  = events{cursor, 2};
        value = events{cursor, 3};
        switch name
            case 'ackAll'
                A.acked(A.count > 0) = true;
            case 'reset'
                reset = true;
            case 'replaceFilter'
                % Modeled constraint: no filter change while the crusher runs.
                if ~C.crusherRunning
                    switch value
                        case 'prefilter'
                            pl.loadPre = 0;
                        case 'hepa'
                            pl.loadHepa = 0;
                        case 'carbon'
                            pl.loadCarbon = 0;
                            pl.carbonSat = 0;
                        otherwise
                            error('AEROVENT:event', 'Unknown filter "%s"', value);
                    end
                end
            case 'preloadFilters'
                f = P.clamp(value, 0, 1);
                pl.loadPre    = f;
                pl.loadHepa   = f * 0.8;
                pl.loadCarbon = f * 0.1;
                pl.carbonSat  = f * 0.9;
            case 'sensorFault'
                idx = find(strcmp(K.sensorNames, value{1}), 1);
                if isempty(idx)
                    error('AEROVENT:event', 'Unknown sensor "%s"', value{1});
                end
                code = find(strcmp({'ok', 'frozen', 'failed'}, value{2}), 1);
                if isempty(code)
                    error('AEROVENT:event', 'Unknown sensor fault "%s"', value{2});
                end
                U.sensorFaults(idx) = code - 1;
            otherwise
                if ~isfield(U, name)
                    error('AEROVENT:event', 'Unknown event "%s"', name);
                end
                U.(name) = value;
                U = boundInputs(U, P);
        end
        cursor = cursor + 1;
    end

    % 2. Plant physics, driven by the controller outputs of the previous scan.
    if U.fanFault
        fanSpeed = P.approach(pl.fanSpeed, 0, K.fanCoastdownPerS * dt);
    else
        fanSpeed = P.approach(pl.fanSpeed, C.speedCmd, (cfg.vfdRampPctPerS / 100) * dt);
    end
    levDamper = P.approach(pl.levDamper, C.levDamperCmd, K.damperRatePerS * dt);
    flows = P.solveFlows(fanSpeed, levDamper, [pl.loadPre, pl.loadHepa, pl.loadCarbon, U.ductObstruction], cfg);

    supplyTarget = max(0, flows.qTotalM3h - cfg.supplyOffsetM3h + U.supplyBiasM3h);
    qSupply = pl.qSupply + (supplyTarget - pl.qSupply) * (1 - exp(-dt / K.supplyLagS));
    if U.doorOpen
        leak = cfg.leakCoeff * K.doorLeakFactor;
    else
        leak = cfg.leakCoeff;
    end
    roomDp = P.roomPressureFromImbalance(flows.qTotalM3h, qSupply, leak, cfg.leakExp);

    crusherOn = C.crusherRunning;
    eta = P.captureEfficiency(flows.hoodVelocity, cfg.hoodVelocityTarget, cfg.captureEffMax);
    if crusherOn
        dustGenPerH = cfg.dustGenMgPerMin * 60 * U.dustGenMultiplier;   % mg/h
        vocGenPerH  = cfg.vocGenPerMin * 60 * U.dustGenMultiplier;      % idx.m3/h
        heatKw = U.occupants * cfg.occupantHeatKw + cfg.crusherHeatKw + U.extraHeatKw;
    else
        dustGenPerH = 0;
        vocGenPerH  = 0;
        heatKw = U.occupants * cfg.occupantHeatKw + U.extraHeatKw;
    end
    dust = P.stepWellMixed(pl.dust, dustGenPerH * (1 - eta), flows.qTotalM3h, cfg.depositionPerH, cfg.roomVolumeM3, dtH);
    voc  = P.stepWellMixed(pl.voc, vocGenPerH * (1 - eta), flows.qTotalM3h, 0, cfg.roomVolumeM3, dtH);
    temp = P.stepTemperature(pl.temp, heatKw, flows.qTotalM3h, cfg.tempSupplyC, cfg.tempAmbientC, ...
        cfg.envelopeUaKwPerK, cfg.roomVolumeM3, cfg.thermalMassMult, dtH);

    % Filters: dust reaching the filter bank = captured at source + carried by room air.
    dustToFiltersMg = (dustGenPerH * eta + flows.qTotalM3h * dust) * dtH * U.filterLoadAccel;
    loadPre    = P.advanceLoading(pl.loadPre, dustToFiltersMg * cfg.splitPrefilter, cfg.prefilterCapG);
    loadHepa   = P.advanceLoading(pl.loadHepa, dustToFiltersMg * cfg.splitHepa, cfg.hepaCapG);
    loadCarbon = P.advanceLoading(pl.loadCarbon, dustToFiltersMg * cfg.splitCarbon, cfg.hepaCapG);
    % Carbon adsorption budget is tracked separately from particulate loading.
    vocToCarbon = (vocGenPerH * eta + flows.qTotalM3h * voc) * dtH * U.filterLoadAccel;
    carbonSat = P.clamp(pl.carbonSat + vocToCarbon / cfg.carbonCapUnits, 0, 1);

    powerKw = P.affinityPowerKw(cfg.fanRatedPowerKw, fanSpeed);

    pl.fanSpeed = fanSpeed;   pl.levDamper = levDamper; pl.qSupply = qSupply;
    pl.dust = dust;           pl.voc = voc;             pl.temp = temp;
    pl.loadPre = loadPre;     pl.loadHepa = loadHepa;   pl.loadCarbon = loadCarbon;
    pl.carbonSat = carbonSat;
    if fanSpeed > 0.02
        fanRunHours = fanRunHours + dtH;
    end

    t = t + dt;

    % 3. Sensors sample the new plant state (seeded noise keeps runs reproducible).
    if U.occupants > 0
        motionTruth = 1;
    else
        motionTruth = 0;
    end
    truths = [motionTruth, dust, voc, temp, roomDp, flows.qTotalM3h, flows.hoodVelocity, ...
        flows.dpPre, flows.dpCarbon, flows.dpHepa, fanSpeed];
    for i = 1:K.nSensors
        noise = 0;
        sigma = K.noiseAbs(i) + K.noiseRel(i) * abs(truths(i));
        if U.noiseEnabled && sigma > 0
            [sample, seed] = P.nextNoise(seed);
            noise = sample * sigma;
        end
        fault = U.sensorFaults(i);
        if fault == 2                                   % failed: no signal
            sens.value(i) = NaN;
            sens.quality(i) = 2;
        elseif fault == 1                               % frozen: last value, stale after timeout
            if t - sens.updatedAt(i) > cfg.staleTimeoutS
                sens.quality(i) = 1;
            elseif sens.quality(i) ~= 2
                sens.quality(i) = 0;
            end
        else                                            % ok
            v = truths(i) + noise;
            if isfinite(v)
                sens.value(i) = v;
                sens.quality(i) = 0;
                sens.updatedAt(i) = t;
            else
                sens.value(i) = NaN;
                sens.quality(i) = 2;
            end
        end
    end

    % 4. Controller scan and alarm management (uses the control state before this scan).
    prevMode = C.mode;
    prevGenSetpoint = C.genSetpointM3h;
    [C, A] = stepControl(C, A, sens, U, cfg, carbonSat, reset, t, dt, P, K);

    % 5. Records.
    smartKwh    = smartKwh + powerKw * dtH;
    baselineKwh = baselineKwh + baselinePowerKw * dtH;
    % Energy "saved" while the ventilation requirement is not met is not a saving: track it.
    if prevMode ~= K.INIT && flows.qGeneralM3h < 0.85 * prevGenSetpoint
        unmetSeconds = unmetSeconds + dt;
    end

    out.t(k) = t;                         out.mode(k) = C.mode;
    out.fanSpeed(k) = fanSpeed;           out.speedCmd(k) = C.speedCmd;
    out.qTotal(k) = flows.qTotalM3h;      out.qGeneral(k) = flows.qGeneralM3h;
    out.qLev(k) = flows.qLevM3h;          out.qSupply(k) = qSupply;
    out.ach(k) = flows.qGeneralM3h / cfg.roomVolumeM3;
    out.roomDp(k) = roomDp;               out.hoodVel(k) = flows.hoodVelocity;
    out.captureEff(k) = eta;
    out.dust(k) = dust;                   out.voc(k) = voc;       out.temp(k) = temp;
    out.loadPre(k) = loadPre;             out.loadHepa(k) = loadHepa;
    out.loadCarbon(k) = loadCarbon;       out.carbonSat(k) = carbonSat;
    out.dpPre(k) = flows.dpPre;           out.dpCarbon(k) = flows.dpCarbon;
    out.dpHepa(k) = flows.dpHepa;
    out.powerKw(k) = powerKw;             out.baselinePowerKw(k) = baselinePowerKw;
    out.smartKwh(k) = smartKwh;           out.baselineKwh(k) = baselineKwh;
    out.permit(k) = C.permit;             out.crusherRunning(k) = C.crusherRunning;
    out.activeAlarms(k) = sum(A.active);
end

% ---- Summary -------------------------------------------------------------
out.modeNames = K.modeNames;
out.summary.simulatedSeconds = t;
out.summary.smartKwh         = smartKwh;
out.summary.baselineKwh      = baselineKwh;
out.summary.savingsPercent   = P.savingsPercent(baselineKwh, smartKwh);   % result of the run, never preset
out.summary.unmetSeconds     = unmetSeconds;
out.summary.fanRunHours      = fanRunHours;
out.summary.finalMode        = K.modeNames{C.mode};
out.alarms.code      = K.alarmNames;
out.alarms.active    = A.active;
out.alarms.acked     = A.acked;
out.alarms.count     = A.count;
out.alarms.raisedAt  = A.raisedAt;
out.alarms.clearedAt = A.clearedAt;
end

% =========================================================================
% Constants
% =========================================================================

function K = constants()
% Operating states (same order as the web application).
K.modeNames = {'INIT', 'STANDBY', 'OCCUPIED', 'PRESTART', 'ACTIVE', 'ELEVATED', ...
    'PURGE', 'MAINT_REQUIRED', 'FAULT', 'EMERGENCY', 'RECOVERY'};
K.INIT = 1; K.STANDBY = 2; K.OCCUPIED = 3; K.PRESTART = 4; K.ACTIVE = 5; K.ELEVATED = 6;
K.PURGE = 7; K.MAINT_REQUIRED = 8; K.FAULT = 9; K.EMERGENCY = 10; K.RECOVERY = 11;

% Sensors.
K.sensorNames = {'motion', 'dust', 'voc', 'temp', 'roomDp', 'flowTotal', 'hoodVel', ...
    'dpPre', 'dpCarbon', 'dpHepa', 'fanSpeed'};
K.nSensors = 11;
K.S_MOTION = 1; K.S_DUST = 2; K.S_VOC = 3; K.S_TEMP = 4; K.S_ROOMDP = 5; K.S_FLOW = 6;
K.S_HOODVEL = 7; K.S_DPPRE = 8; K.S_DPCARBON = 9; K.S_DPHEPA = 10; K.S_FANSPEED = 11;
% Noise standard deviation per sensor: absolute + proportional part (assumed).
K.noiseAbs = [0, 0.01, 0.05, 0.03, 0.12, 2,     0.005, 0.3,   0.3,   0.3,   0];
K.noiseRel = [0, 0.02, 0.02, 0,    0,    0.004, 0.004, 0.005, 0.005, 0.005, 0];

% Alarm catalogue. The first 15 are critical and latching: cause cleared,
% acknowledged and reset are all required. The rest are warnings (non-latching).
K.alarmNames = {'EMERGENCY', 'FAN_FAIL', 'AIRFLOW_LOW', 'HOOD_VEL_LOW', 'EXTRACTION_NOT_PROVEN', ...
    'PRESSURE_CRIT', 'DUST_CRIT', 'TEMP_CRIT', 'FILTER_BLOCKED', 'SENSOR_ROOMDP', 'SENSOR_FLOW', ...
    'SENSOR_HOODVEL', 'SENSOR_FANSPEED', 'INIT_FAILED', 'RECOVERY_FAILED', ...
    'AIRFLOW_DEV', 'PRESSURE_DEV', 'DUST_HIGH', 'VOC_HIGH', 'TEMP_HIGH', 'FILTER_PRE_MAINT', ...
    'FILTER_HEPA_MAINT', 'CARBON_SAT', 'SENSOR_MOTION', 'SENSOR_DUST', 'SENSOR_VOC', ...
    'SENSOR_TEMP', 'SENSOR_FILTERDP'};
K.nAlarms = 28;
K.critical = [true(1, 15), false(1, 13)];
K.latching = K.critical;
K.A_EMERGENCY = 1; K.A_FAN_FAIL = 2; K.A_AIRFLOW_LOW = 3; K.A_HOOD_VEL_LOW = 4;
K.A_EXTRACTION_NOT_PROVEN = 5; K.A_PRESSURE_CRIT = 6; K.A_DUST_CRIT = 7; K.A_TEMP_CRIT = 8;
K.A_FILTER_BLOCKED = 9; K.A_SENSOR_ROOMDP = 10; K.A_SENSOR_FLOW = 11; K.A_SENSOR_HOODVEL = 12;
K.A_SENSOR_FANSPEED = 13; K.A_INIT_FAILED = 14; K.A_RECOVERY_FAILED = 15;
K.A_AIRFLOW_DEV = 16; K.A_PRESSURE_DEV = 17; K.A_DUST_HIGH = 18; K.A_VOC_HIGH = 19;
K.A_TEMP_HIGH = 20; K.A_FILTER_PRE_MAINT = 21; K.A_FILTER_HEPA_MAINT = 22; K.A_CARBON_SAT = 23;
K.A_SENSOR_MOTION = 24; K.A_SENSOR_DUST = 25; K.A_SENSOR_VOC = 26; K.A_SENSOR_TEMP = 27;
K.A_SENSOR_FILTERDP = 28;
K.reopenWindowS = 10;   % a warning that re-triggers within this window keeps its acknowledgement

% Plant constants (assumed).
K.supplyLagS       = 1;      % supply air handler response time constant, s
K.damperRatePerS   = 0.25;   % hood damper stroke rate, fraction per second
K.fanCoastdownPerS = 0.2;    % deceleration of a failed fan, speed fraction per second
K.doorLeakFactor   = 4;      % an open door multiplies envelope leakage by this factor

% Controller constants (assumed demonstration values).
K.fanDeviation       = 0.1;   % feedback below expected speed by this much = not following
K.fanFailDelayS      = 4;
K.airflowDelayS      = 12;
K.airflowCritFrac    = 0.8;
K.airflowWarnFrac    = 0.9;
K.proveFrac          = 0.9;
K.contaminantDelayS  = 5;
K.elevatedExitFrac   = 0.8;
K.elevatedExitDelayS = 30;
K.blockedLoading     = 0.97;
K.initSelfTestS      = 3;
K.initTimeoutS       = 45;
K.recoveryTimeoutS   = 60;
K.trimGainPerS       = 0.2;
K.maintHysteresis    = 0.03;
K.estimateSmoothing  = 0.15;
K.trimMin            = -0.2;
K.trimMax            = 0.4;
K.settledBand        = 0.03;
K.pressureCritHighPa = -1;
K.pressureCritLowPa  = -30;
end

% =========================================================================
% Inputs
% =========================================================================

function U = defaultInputs(noiseEnabled, K)
U.occupants         = 0;
U.crusherRequest    = false;
U.dustGenMultiplier = 1;
U.extraHeatKw       = 0;
U.filterLoadAccel   = 1;
U.ductObstruction   = 0;
U.supplyBiasM3h     = 0;
U.doorOpen          = false;
U.fanFault          = false;
U.emergency         = false;
U.manualMinSpeedPct = 0;
U.noiseEnabled      = logical(noiseEnabled);
U.sensorFaults      = zeros(1, K.nSensors);   % 0 ok, 1 frozen, 2 failed
end

function U = boundInputs(U, P)
% Disturbance and operator-request inputs are validated and bounded.
U.occupants         = round(P.clamp(finiteOr(U.occupants, 0), 0, 20));
U.dustGenMultiplier = P.clamp(finiteOr(U.dustGenMultiplier, 1), 0, 20);
U.extraHeatKw       = P.clamp(finiteOr(U.extraHeatKw, 0), 0, 30);
U.filterLoadAccel   = P.clamp(finiteOr(U.filterLoadAccel, 1), 0, 5000);
U.ductObstruction   = P.clamp(finiteOr(U.ductObstruction, 0), 0, 0.95);
U.supplyBiasM3h     = P.clamp(finiteOr(U.supplyBiasM3h, 0), -1000, 1000);
U.manualMinSpeedPct = P.clamp(finiteOr(U.manualMinSpeedPct, 0), 0, 100);
U.crusherRequest    = logical(U.crusherRequest);
U.doorOpen          = logical(U.doorOpen);
U.fanFault          = logical(U.fanFault);
U.emergency         = logical(U.emergency);
U.noiseEnabled      = logical(U.noiseEnabled);
end

function y = finiteOr(x, fallback)
if isfinite(x)
    y = x;
else
    y = fallback;
end
end

% =========================================================================
% Alarms
% =========================================================================

function A = emptyAlarms(K)
A.active    = false(1, K.nAlarms);
A.cond      = false(1, K.nAlarms);
A.acked     = false(1, K.nAlarms);
A.count     = zeros(1, K.nAlarms);
A.raisedAt  = NaN(1, K.nAlarms);
A.clearedAt = NaN(1, K.nAlarms);
end

function A = updateAlarms(A, conditions, t, resetRequested, K)
% One active entry per alarm code (no flooding).
% Warnings clear when their condition clears.
% Latching alarms clear only when: condition gone AND acknowledged AND reset requested.
% Acknowledging never clears anything.
for i = 1:K.nAlarms
    condition = conditions(i);
    if A.active(i)
        A.cond(i) = condition;
        if ~condition
            if K.latching(i)
                mayClear = resetRequested && A.acked(i);
            else
                mayClear = true;
            end
            if mayClear
                A.active(i) = false;
                A.clearedAt(i) = t;
            end
        end
    elseif condition
        reopen = ~K.latching(i) && ~isnan(A.clearedAt(i)) && (t - A.clearedAt(i) <= K.reopenWindowS);
        if ~reopen
            A.acked(i) = false;
            A.raisedAt(i) = t;
        end
        A.active(i) = true;
        A.cond(i) = true;
        A.clearedAt(i) = NaN;
        A.count(i) = A.count(i) + 1;
    end
end
end

% =========================================================================
% Controller (11-state machine)
% =========================================================================

function C = initialControl(cfg, P, K)
C.mode           = K.INIT;
C.modeSince      = 0;
C.permit         = false;
C.crusherRunning = false;
C.startLockout   = false;
C.genSetpointM3h = P.requiredGeneralAirflow(cfg.roomVolumeM3, cfg.achStandby);
C.speedCmd       = P.clamp(C.genSetpointM3h / cfg.fanRatedFlowM3h, 0, 1);
C.expectedSpeed  = 0;
C.trim           = 0;
C.levDamperCmd   = 0;
C.lastMotionAt   = -1e9;
C.occupied       = false;
C.demandElevated = false;
C.purgeUntil     = 0;
C.filterEstPre   = NaN;
C.filterEstHepa  = NaN;
C.pendingPulses  = false(1, K.nAlarms);
% Timers: seconds for which each condition has been continuously true.
C.timers = struct('flowLow', 0, 'flowDev', 0, 'pCrit', 0, 'pDev', 0, 'dustCrit', 0, 'dustHi', 0, ...
    'tempCrit', 0, 'tempHi', 0, 'vocHi', 0, 'hood', 0, 'fan', 0, 'blocked', 0, ...
    'elevIn', 0, 'elevOut', 0, 'recover', 0, 'init', 0, 'prove', 0);
end

function [tf, value] = held(value, condition, delay, dt)
% True once condition has been continuously true for delay seconds.
if condition
    value = value + dt;
else
    value = 0;
end
tf = value >= delay;
end

function [mode, modeSince, T] = go(to, mode, modeSince, T, t)
% Change operating state. Entering a new state restarts the proving timers.
if to ~= mode
    mode = to;
    modeSince = t;
    T.prove = 0;
    T.recover = 0;
    T.init = 0;
end
end

function y = nonNegative(x)
% max(0, x) that keeps NaN ("not trustworthy") as NaN.
if isnan(x)
    y = NaN;
else
    y = max(0, x);
end
end

function [C, A] = stepControl(prev, prevA, sens, U, cfg, carbonSatEstimate, resetRequested, t, dt, P, K)
% One controller scan. The controller sees only sensor readings, operator
% requests and its own memory. It never sees the hidden plant state.
% Priority: emergency > critical fault > recovery > normal demand logic > energy saving.

T = prev.timers;

% --- Measurements derived from sensor readings (NaN = not trustworthy) ----
usable = (sens.quality == 0) & isfinite(sens.value);
trusted = sens.value;
trusted(~usable) = NaN;

area = P.hoodOpeningArea(cfg.hoodWidthM, cfg.hoodDepthM);
qTotalRaw = trusted(K.S_FLOW);
hoodVelRaw = trusted(K.S_HOODVEL);
if isnan(hoodVelRaw)
    mQLev = NaN;
else
    mQLev = max(0, hoodVelRaw) * area * 3600;
end
% General = measured total - measured hood branch, so the two never double count.
if isnan(qTotalRaw) || isnan(mQLev)
    mQGeneral = NaN;
else
    mQGeneral = max(0, qTotalRaw - mQLev);
end
mQTotal   = nonNegative(qTotalRaw);
mHoodVel  = nonNegative(hoodVelRaw);
mRoomDp   = trusted(K.S_ROOMDP);
mDust     = nonNegative(trusted(K.S_DUST));
mVoc      = nonNegative(trusted(K.S_VOC));
mTemp     = trusted(K.S_TEMP);
mFanSpeed = trusted(K.S_FANSPEED);
mDpPre    = nonNegative(trusted(K.S_DPPRE));
mDpHepa   = nonNegative(trusted(K.S_DPHEPA));
motionRaw = trusted(K.S_MOTION);

% --- Fan tracking: separate a normal VFD ramp from a fan that is not following
expectedSpeed = P.approach(prev.expectedSpeed, prev.speedCmd, (cfg.vfdRampPctPerS / 100) * dt);
settled = abs(expectedSpeed - prev.speedCmd) < K.settledBand;
fanFollowing = ~isnan(mFanSpeed) && mFanSpeed >= expectedSpeed - K.fanDeviation;

% --- Occupancy: absent motion alone never proves the room is empty ---------
motionKnown = ~isnan(motionRaw);
if motionKnown
    motion = motionRaw > 0.5;
else
    motion = true;   % fail-safe: unknown = occupied
end
if motion
    lastMotionAt = t;
else
    lastMotionAt = prev.lastMotionAt;
end
occupied = (t - lastMotionAt) < cfg.occupancyOffDelayS;

% --- Filter loading estimate from differential pressure --------------------
filterEstPre  = smoothEstimate(prev.filterEstPre, mDpPre, mQTotal, 'prefilter', cfg, P, K);
filterEstHepa = smoothEstimate(prev.filterEstHepa, mDpHepa, mQTotal, 'hepa', cfg, P, K);
preMaint    = maintDue(filterEstPre, prevA.active(K.A_FILTER_PRE_MAINT), cfg, P, K);
hepaMaint   = maintDue(filterEstHepa, prevA.active(K.A_FILTER_HEPA_MAINT), cfg, P, K);
carbonMaint = maintDue(carbonSatEstimate, prevA.active(K.A_CARBON_SAT), cfg, P, K);
maintFlag = preMaint || hepaMaint || carbonMaint;

% --- Alarm conditions -------------------------------------------------------
pressureOk = ~isnan(mRoomDp) && P.pressureInRange(mRoomDp, cfg.pressureMinPa, cfg.pressureMaxPa);
flowOk = ~isnan(mQGeneral) && mQGeneral >= K.proveFrac * prev.genSetpointM3h;
hoodOk = ~isnan(mHoodVel) && mHoodVel >= K.proveFrac * cfg.hoodVelocityTarget;

[flowLow, T.flowLow] = held(T.flowLow, ...
    ~isnan(mQGeneral) && settled && mQGeneral < K.airflowCritFrac * prev.genSetpointM3h, K.airflowDelayS, dt);
[flowDev, T.flowDev] = held(T.flowDev, ...
    ~isnan(mQGeneral) && settled && mQGeneral < K.airflowWarnFrac * prev.genSetpointM3h, K.airflowDelayS, dt);
[pCrit, T.pCrit] = held(T.pCrit, ...
    ~isnan(mRoomDp) && (mRoomDp > K.pressureCritHighPa || mRoomDp < K.pressureCritLowPa), cfg.pressureAlarmDelayS, dt);
[pDev, T.pDev] = held(T.pDev, ~isnan(mRoomDp) && ~pressureOk, cfg.pressureAlarmDelayS, dt);
[dustCrit, T.dustCrit] = held(T.dustCrit, ~isnan(mDust) && mDust > cfg.dustCrit, K.contaminantDelayS, dt);
[dustHi, T.dustHi] = held(T.dustHi, ~isnan(mDust) && mDust > cfg.dustWarn, K.contaminantDelayS, dt);
[tempCrit, T.tempCrit] = held(T.tempCrit, ~isnan(mTemp) && mTemp > cfg.tempCrit, K.contaminantDelayS, dt);
[tempHi, T.tempHi] = held(T.tempHi, ~isnan(mTemp) && mTemp > cfg.tempWarn, K.contaminantDelayS, dt);
[vocHi, T.vocHi] = held(T.vocHi, ~isnan(mVoc) && mVoc > cfg.vocWarn, K.contaminantDelayS, dt);
% A latched hood alarm keeps its cause "present" until face velocity is actually back.
[hoodHeld, T.hood] = held(T.hood, prev.permit && ~isnan(mHoodVel) && ~hoodOk, cfg.lossDelayS, dt);
hoodLost = hoodHeld || (prevA.active(K.A_HOOD_VEL_LOW) && ~hoodOk);
[fanFail, T.fan] = held(T.fan, ~isnan(mFanSpeed) && prev.speedCmd > 0.05 && ~fanFollowing, K.fanFailDelayS, dt);
estPre = filterEstPre;
if isnan(estPre)
    estPre = 0;
end
estHepa = filterEstHepa;
if isnan(estHepa)
    estHepa = 0;
end
[blocked, T.blocked] = held(T.blocked, estPre >= K.blockedLoading || estHepa >= K.blockedLoading, K.contaminantDelayS, dt);

% The warning-level twin of a critical alarm is suppressed while the critical one is true.
conditions = false(1, K.nAlarms);
conditions(K.A_EMERGENCY)         = U.emergency;
conditions(K.A_FAN_FAIL)          = fanFail;
conditions(K.A_AIRFLOW_LOW)       = flowLow;
conditions(K.A_AIRFLOW_DEV)       = flowDev && ~flowLow;
conditions(K.A_HOOD_VEL_LOW)      = hoodLost;
conditions(K.A_PRESSURE_DEV)      = pDev && ~pCrit;
conditions(K.A_PRESSURE_CRIT)     = pCrit;
conditions(K.A_DUST_HIGH)         = dustHi && ~dustCrit;
conditions(K.A_DUST_CRIT)         = dustCrit;
conditions(K.A_VOC_HIGH)          = vocHi;
conditions(K.A_TEMP_HIGH)         = tempHi && ~tempCrit;
conditions(K.A_TEMP_CRIT)         = tempCrit;
conditions(K.A_FILTER_PRE_MAINT)  = preMaint;
conditions(K.A_FILTER_HEPA_MAINT) = hepaMaint;
conditions(K.A_CARBON_SAT)        = carbonMaint;
conditions(K.A_FILTER_BLOCKED)    = blocked;
conditions(K.A_SENSOR_MOTION)     = ~usable(K.S_MOTION);
conditions(K.A_SENSOR_DUST)       = ~usable(K.S_DUST);
conditions(K.A_SENSOR_VOC)        = ~usable(K.S_VOC);
conditions(K.A_SENSOR_TEMP)       = ~usable(K.S_TEMP);
conditions(K.A_SENSOR_ROOMDP)     = ~usable(K.S_ROOMDP);
conditions(K.A_SENSOR_FLOW)       = ~usable(K.S_FLOW);
conditions(K.A_SENSOR_HOODVEL)    = ~usable(K.S_HOODVEL);
conditions(K.A_SENSOR_FILTERDP)   = ~usable(K.S_DPPRE) || ~usable(K.S_DPCARBON) || ~usable(K.S_DPHEPA);
conditions(K.A_SENSOR_FANSPEED)   = ~usable(K.S_FANSPEED);
conditions(prev.pendingPulses)    = true;
A = updateAlarms(prevA, conditions, t, resetRequested, K);

% --- Demand (with hysteresis so the mode cannot chatter) --------------------
dustUnknownWhileCrushing = prev.permit && isnan(mDust);
demandHigh = (~isnan(mDust) && mDust > cfg.dustWarn) || (~isnan(mVoc) && mVoc > cfg.vocWarn) ...
    || (~isnan(mTemp) && mTemp > cfg.tempWarn) || dustUnknownWhileCrushing;
demandLow = (isnan(mDust) || mDust < K.elevatedExitFrac * cfg.dustWarn) ...
    && (isnan(mVoc) || mVoc < K.elevatedExitFrac * cfg.vocWarn) ...
    && (isnan(mTemp) || mTemp < cfg.tempWarn - 1) ...
    && ~dustUnknownWhileCrushing;
demandElevated = prev.demandElevated;
[enterElevated, T.elevIn] = held(T.elevIn, demandHigh, K.contaminantDelayS, dt);
[exitElevated, T.elevOut] = held(T.elevOut, demandLow, K.elevatedExitDelayS, dt);
if ~demandElevated && enterElevated
    demandElevated = true;
elseif demandElevated && exitElevated
    demandElevated = false;
end

% --- State machine ----------------------------------------------------------
mode = prev.mode;
modeSince = prev.modeSince;
permit = prev.permit;
purgeUntil = prev.purgeUntil;
startLockout = prev.startLockout && U.crusherRequest;   % released when the operator withdraws the request
pendingPulses = false(1, K.nAlarms);

% Where to go when nothing special is happening.
if demandElevated
    idleTarget = K.ELEVATED;
elseif maintFlag
    idleTarget = K.MAINT_REQUIRED;
elseif occupied
    idleTarget = K.OCCUPIED;
else
    idleTarget = K.STANDBY;
end

otherCriticals = A.active & K.critical;
otherCriticals(K.A_EMERGENCY) = false;
healthy = pressureOk && flowOk && fanFollowing;

if A.active(K.A_EMERGENCY)
    if U.crusherRequest
        startLockout = true;
    end
    permit = false;
    [mode, modeSince, T] = go(K.EMERGENCY, mode, modeSince, T, t);
elseif any(otherCriticals)
    if U.crusherRequest
        startLockout = true;
    end
    permit = false;
    [mode, modeSince, T] = go(K.FAULT, mode, modeSince, T, t);
elseif mode == K.FAULT || mode == K.EMERGENCY
    [mode, modeSince, T] = go(K.RECOVERY, mode, modeSince, T, t);
elseif mode == K.RECOVERY
    [recovered, T.recover] = held(T.recover, healthy, cfg.recoveryTimeS, dt);
    if recovered
        [mode, modeSince, T] = go(idleTarget, mode, modeSince, T, t);
    elseif t - modeSince > K.recoveryTimeoutS
        pendingPulses(K.A_RECOVERY_FAILED) = true;
    end
elseif mode == K.INIT
    selfTestDone = false;
    if t - modeSince >= K.initSelfTestS
        [selfTestDone, T.init] = held(T.init, healthy, K.initSelfTestS, dt);
    end
    if selfTestDone
        [mode, modeSince, T] = go(idleTarget, mode, modeSince, T, t);
    elseif t - modeSince > K.initTimeoutS
        pendingPulses(K.A_INIT_FAILED) = true;
    end
elseif permit
    % Crusher is permitted to run (ACTIVE / ELEVATED).
    if ~U.crusherRequest
        permit = false;
        purgeUntil = t + cfg.purgeDurationS;
        [mode, modeSince, T] = go(K.PURGE, mode, modeSince, T, t);
    elseif demandElevated
        [mode, modeSince, T] = go(K.ELEVATED, mode, modeSince, T, t);
    else
        [mode, modeSince, T] = go(K.ACTIVE, mode, modeSince, T, t);
    end
elseif U.crusherRequest && ~startLockout
    if mode ~= K.PRESTART
        [mode, modeSince, T] = go(K.PRESTART, mode, modeSince, T, t);
    else
        [proven, T.prove] = held(T.prove, hoodOk && flowOk && pressureOk && fanFollowing, cfg.proveTimeS, dt);
        if proven
            permit = true;
            [mode, modeSince, T] = go(K.ACTIVE, mode, modeSince, T, t);
        elseif t - modeSince > cfg.prestartTimeoutS
            pendingPulses(K.A_EXTRACTION_NOT_PROVEN) = true;
        end
    end
elseif mode == K.PURGE && (t < purgeUntil || (~isnan(mDust) && mDust >= 0.5 * cfg.dustWarn))
    % Purge keeps running.
else
    [mode, modeSince, T] = go(idleTarget, mode, modeSince, T, t);
end

% --- Setpoints --------------------------------------------------------------
frozen = (mode == K.EMERGENCY);   % no shutdown sequence is prescribed: hold the last ventilation command
switch mode
    case {K.INIT, K.STANDBY}
        ach = cfg.achStandby;
        levDamperCmd = 0;
    case K.MAINT_REQUIRED
        if occupied
            ach = cfg.achTarget;
        else
            ach = cfg.achStandby;
        end
        levDamperCmd = 0;
    case {K.OCCUPIED, K.RECOVERY}
        ach = cfg.achTarget;
        levDamperCmd = 0;
    case K.ELEVATED
        ach = cfg.achBoost;
        if permit
            levDamperCmd = 1;
        else
            levDamperCmd = 0;
        end
    otherwise   % PRESTART, ACTIVE, PURGE, FAULT, EMERGENCY
        ach = cfg.achTarget;
        levDamperCmd = 1;
end
ach = max(ach, cfg.achFloor);
if frozen
    genSetpointM3h = prev.genSetpointM3h;
    levDamperCmd = prev.levDamperCmd;
else
    genSetpointM3h = P.requiredGeneralAirflow(cfg.roomVolumeM3, ach);
end

% --- Fan speed command: feed-forward + slow airflow trim, never below modeled constraints
totalSetpoint = P.totalFlowForGeneral(genSetpointM3h, levDamperCmd, cfg);
feedForward = totalSetpoint / cfg.fanRatedFlowM3h;
trim = prev.trim;
fanFaulted = A.active(K.A_FAN_FAIL);
if ~isnan(mQTotal) && settled && ~fanFaulted && ~frozen
    trim = P.clamp(trim + ((K.trimGainPerS * (totalSetpoint - mQTotal)) / cfg.fanRatedFlowM3h) * dt, K.trimMin, K.trimMax);
end
required = P.clamp(feedForward + trim, 0, 1);
floorFlow = P.totalFlowForGeneral(P.requiredGeneralAirflow(cfg.roomVolumeM3, cfg.achFloor), levDamperCmd, cfg);
floorSpeed = P.clamp(floorFlow / cfg.fanRatedFlowM3h, 0, 1);
manual = P.clamp(U.manualMinSpeedPct / 100, 0, 1);
% A manual request can only ever ADD ventilation. Anything below the requirement is ignored.
if frozen
    speedCmd = prev.speedCmd;
else
    speedCmd = max([required, floorSpeed, manual]);
end

C = prev;
C.mode           = mode;
C.modeSince      = modeSince;
C.permit         = permit;
C.crusherRunning = permit && U.crusherRequest && (mode == K.ACTIVE || mode == K.ELEVATED);
C.startLockout   = startLockout;
C.speedCmd       = speedCmd;
C.expectedSpeed  = expectedSpeed;
C.trim           = trim;
C.genSetpointM3h = genSetpointM3h;
C.levDamperCmd   = levDamperCmd;
C.timers         = T;
C.lastMotionAt   = lastMotionAt;
C.occupied       = occupied;
C.demandElevated = demandElevated;
C.purgeUntil     = purgeUntil;
C.filterEstPre   = filterEstPre;
C.filterEstHepa  = filterEstHepa;
C.pendingPulses  = pendingPulses;
end

function est = smoothEstimate(old, dp, qTotal, stage, cfg, P, K)
% Follow real step changes (e.g. a replaced element) at once; smooth sensor noise otherwise.
est = old;
if isnan(qTotal) || isnan(dp)
    return   % not determinable: keep the last estimate
end
raw = P.estimateLoadingFromDp(dp, qTotal, stage, cfg);
if isnan(raw)
    return
end
if isnan(old) || abs(raw - old) > 0.1
    est = raw;
else
    est = old + (raw - old) * K.estimateSmoothing;
end
end

function tf = maintDue(loading, alarmActive, cfg, P, K)
% Threshold with hysteresis: once notified, loading must drop clearly below before it clears.
if isnan(loading)
    tf = alarmActive;
elseif P.maintenanceDue(loading, cfg.filterMaintPct)
    tf = true;
else
    tf = alarmActive && loading > cfg.filterMaintPct / 100 - K.maintHysteresis;
end
end
