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
%   The physics, sensors, controller and alarms are in aerovent_engine.m.
%   For the interactive window, run aerovent_live.
%
%   Not ported from the web application: alarm log records and reason texts,
%   the remaining-filter-life estimate.
%
%   Educational simulator only. It is not connected to equipment and is not
%   a safety controller.

if nargin < 4
    noiseEnabled = true;
end
if nargin < 2 || isempty(events)
    events = cell(0, 3);
end

E = aerovent_engine();
K = E.constants();
P = aerovent_physics();
nSteps = round(seconds / cfg.dtS);

% Sort events by time (stable: same-time events keep their listed order).
if size(events, 1) > 1
    [~, order] = sort(cell2mat(events(:, 1)));
    events = events(order, :);
end
cursor = 1;

S = E.init(cfg, noiseEnabled);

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
out.motion = z; out.occupants = z; out.crusherRequest = z;

% ---- Time loop -----------------------------------------------------------
for k = 1:nSteps
    % Events that are due become this step's actions.
    actions = cell(0, 2);
    while cursor <= size(events, 1) && events{cursor, 1} <= S.t
        actions(end + 1, :) = events(cursor, 2:3); %#ok<AGROW>
        cursor = cursor + 1;
    end

    S = E.step(S, cfg, actions);
    L = S.last;

    out.t(k) = S.t;                       out.mode(k) = S.C.mode;
    out.fanSpeed(k) = S.pl.fanSpeed;      out.speedCmd(k) = S.C.speedCmd;
    out.qTotal(k) = L.qTotal;             out.qGeneral(k) = L.qGeneral;
    out.qLev(k) = L.qLev;                 out.qSupply(k) = S.pl.qSupply;
    out.ach(k) = L.qGeneral / cfg.roomVolumeM3;
    out.roomDp(k) = L.roomDp;             out.hoodVel(k) = L.hoodVel;
    out.captureEff(k) = L.captureEff;
    out.dust(k) = S.pl.dust;              out.voc(k) = S.pl.voc;     out.temp(k) = S.pl.temp;
    out.loadPre(k) = S.pl.loadPre;        out.loadHepa(k) = S.pl.loadHepa;
    out.loadCarbon(k) = S.pl.loadCarbon;  out.carbonSat(k) = S.pl.carbonSat;
    out.dpPre(k) = L.dpPre;               out.dpCarbon(k) = L.dpCarbon;
    out.dpHepa(k) = L.dpHepa;
    out.powerKw(k) = L.powerKw;           out.baselinePowerKw(k) = S.baselinePowerKw;
    out.smartKwh(k) = S.smartKwh;         out.baselineKwh(k) = S.baselineKwh;
    out.permit(k) = S.C.permit;           out.crusherRunning(k) = S.C.crusherRunning;
    out.activeAlarms(k) = sum(S.A.active);
    out.motion(k) = S.sens.quality(K.S_MOTION) == 0 && S.sens.value(K.S_MOTION) > 0.5;   % motion sensor reading
    out.occupants(k) = S.U.occupants;
    out.crusherRequest(k) = S.U.crusherRequest;
end

% ---- Summary -------------------------------------------------------------
out.modeNames = K.modeNames;
out.summary.simulatedSeconds = S.t;
out.summary.smartKwh         = S.smartKwh;
out.summary.baselineKwh      = S.baselineKwh;
out.summary.savingsPercent   = P.savingsPercent(S.baselineKwh, S.smartKwh);   % result of the run, never preset
out.summary.unmetSeconds     = S.unmetSeconds;
out.summary.fanRunHours      = S.fanRunHours;
out.summary.finalMode        = K.modeNames{S.C.mode};
out.alarms.code      = K.alarmNames;
out.alarms.active    = S.A.active;
out.alarms.acked     = S.A.acked;
out.alarms.count     = S.A.count;
out.alarms.raisedAt  = S.A.raisedAt;
out.alarms.clearedAt = S.A.clearedAt;
end
