function aerovent_live()
%AEROVENT_LIVE Interactive, continuously running AEROVENT simulation window.
%
%   Run:   aerovent_live
%
%   Opens a window with:
%     - the operating state and what the controller is doing,
%     - a live drawing of the laboratory, hood, ducts, filters and fan,
%     - sensor readings, live trends and the active alarm list,
%     - controls: people in the room, crusher start request, dust generation,
%       door, fan failure, emergency stop, duct blockage, sensor faults,
%       acknowledge, reset, filter replacement, run / pause / speed.
%
%   The simulation keeps running until you close the window. While the window
%   is open the Command Window is busy; close the window to get >> back.
%
%   Same engine as aerovent_run and aerovent_check (aerovent_engine.m).
%   Readings are shown from the simulated SENSORS: a failed or stale sensor
%   shows "---", never a number.
%
%   Educational simulation only. It is not connected to equipment, is not a
%   safety controller and makes no compliance claim. All values are simulated.

cfg  = aerovent_config();
P    = aerovent_physics();
E    = aerovent_engine();
K    = E.constants();
area = P.hoodOpeningArea(cfg.hoodWidthM, cfg.hoodDepthM);

% ---- Simulation state ------------------------------------------------------
S        = E.init(cfg, true);
pending  = cell(0, 2);     % operator actions waiting for the next step
running  = true;
stepOnce = false;
alive    = true;
speed    = 5;              % simulated seconds per real second
acc      = 0;              % simulated time owed to the loop
windowS  = 300;            % trend window [s]
maxN     = round(windowS / cfg.dtS) + 1;
H        = emptyHistory();

GREEN = [0.20 0.62 0.30]; AMBER = [0.93 0.62 0.10]; RED = [0.85 0.20 0.20];
GREY  = [0.62 0.62 0.62]; BLUE  = [0.15 0.45 0.80]; DARK = [0.25 0.25 0.25];

modeText = {
    'Start-up self-test: proving airflow, room pressure and fan feedback'
    'Room empty: reduced standby ventilation (never switched off)'
    'People present: general ventilation at the target air change rate'
    'Crusher requested: proving extraction before start permission'
    'Crusher running: extraction proven, hood at target face velocity'
    'Elevated demand: dust, VOC or temperature high - ventilation boosted'
    'Crusher stopped: purging the room before ventilation is reduced'
    'Filter maintenance due'
    'Critical fault: crusher permission removed'
    'Emergency stop: crusher blocked, ventilation held'
    'Recovering: checking conditions before normal operation'
    };
modeColor = [BLUE; GREEN; GREEN; BLUE; GREEN; AMBER; BLUE; AMBER; RED; RED; BLUE];

% ---- Window ----------------------------------------------------------------
fig = uifigure('Name', 'AEROVENT - live simulation (educational, simulated values)', ...
    'Position', [30 30 1380 840]);
fig.CloseRequestFcn = @onClose;

root = uigridlayout(fig, [3 2]);
root.RowHeight   = {74, '1x', 20};
root.ColumnWidth = {280, '1x'};

% ---- Status bar ------------------------------------------------------------
bar = uigridlayout(root, [2 4]);
bar.Layout.Row = 1; bar.Layout.Column = [1 2];
bar.RowHeight = {'1x', '1x'}; bar.ColumnWidth = {250, '1x', 190, 250};
bar.Padding = [0 0 0 0]; bar.RowSpacing = 2;
modeLabel = uilabel(bar, 'Text', 'INIT', 'FontSize', 24, 'FontWeight', 'bold', ...
    'HorizontalAlignment', 'center', 'FontColor', [1 1 1], 'BackgroundColor', BLUE);
modeLabel.Layout.Row = [1 2]; modeLabel.Layout.Column = 1;
reasonLabel = uilabel(bar, 'Text', '', 'FontSize', 15, 'FontWeight', 'bold');
reasonLabel.Layout.Row = 1; reasonLabel.Layout.Column = 2;
crusherLabel = uilabel(bar, 'Text', '', 'FontSize', 13);
crusherLabel.Layout.Row = 2; crusherLabel.Layout.Column = 2;
timeLabel = uilabel(bar, 'Text', '', 'FontSize', 13);
timeLabel.Layout.Row = 1; timeLabel.Layout.Column = 3;
alarmLabel = uilabel(bar, 'Text', '', 'FontSize', 13);
alarmLabel.Layout.Row = 2; alarmLabel.Layout.Column = 3;
energyLabel = uilabel(bar, 'Text', '', 'FontSize', 12);
energyLabel.Layout.Row = [1 2]; energyLabel.Layout.Column = 4;

% ---- Controls --------------------------------------------------------------
panel = uipanel(root, 'Title', 'Controls');
panel.Layout.Row = 2; panel.Layout.Column = 1;
cg = uigridlayout(panel, [15 2]);
cg.RowHeight = [repmat({26}, 1, 13), {18, '1x'}];
cg.ColumnWidth = {'1x', '1x'};
cg.RowSpacing = 6;

runBtn = uibutton(cg, 'Text', 'Pause', 'ButtonPushedFcn', @onRun);
runBtn.Layout.Row = 1; runBtn.Layout.Column = 1;
stepBtn = uibutton(cg, 'Text', 'Step 0.5 s', 'Enable', 'off', 'ButtonPushedFcn', @onStep);
stepBtn.Layout.Row = 1; stepBtn.Layout.Column = 2;

place(uilabel(cg, 'Text', 'Speed'), 2, 1);
speedDrop = uidropdown(cg, 'Items', {'1x', '2x', '5x', '10x', '20x'}, 'Value', '5x', ...
    'ValueChangedFcn', @onSpeed);
place(speedDrop, 2, 2);

restartBtn = uibutton(cg, 'Text', 'Restart simulation', 'ButtonPushedFcn', @onRestart);
place(restartBtn, 3, [1 2]);

place(uilabel(cg, 'Text', 'People in room'), 4, 1);
occSpin = uispinner(cg, 'Limits', [0 20], 'Value', 0, 'RoundFractionalValues', 'on', ...
    'ValueChangedFcn', @(src, ~) queue('occupants', src.Value));
place(occSpin, 4, 2);

crusherBox = uicheckbox(cg, 'Text', 'Request crusher start', 'FontWeight', 'bold', ...
    'ValueChangedFcn', @(src, ~) queue('crusherRequest', src.Value));
place(crusherBox, 5, [1 2]);

place(uilabel(cg, 'Text', 'Dust generation  x'), 6, 1);
dustSpin = uispinner(cg, 'Limits', [0 20], 'Value', 1, 'Step', 1, ...
    'ValueChangedFcn', @(src, ~) queue('dustGenMultiplier', src.Value));
place(dustSpin, 6, 2);

place(uilabel(cg, 'Text', 'Duct blocked  [%]'), 7, 1);
ductSpin = uispinner(cg, 'Limits', [0 95], 'Value', 0, 'Step', 10, ...
    'ValueChangedFcn', @(src, ~) queue('ductObstruction', src.Value / 100));
place(ductSpin, 7, 2);

doorBox = uicheckbox(cg, 'Text', 'Door open', ...
    'ValueChangedFcn', @(src, ~) queue('doorOpen', src.Value));
place(doorBox, 8, 1);
noiseBox = uicheckbox(cg, 'Text', 'Sensor noise', 'Value', true, ...
    'ValueChangedFcn', @(src, ~) queue('noiseEnabled', src.Value));
place(noiseBox, 8, 2);

fanBox = uicheckbox(cg, 'Text', 'Fan failure', ...
    'ValueChangedFcn', @(src, ~) queue('fanFault', src.Value));
place(fanBox, 9, 1);
emBox = uicheckbox(cg, 'Text', 'EMERGENCY STOP', 'FontColor', RED, 'FontWeight', 'bold', ...
    'ValueChangedFcn', @(src, ~) queue('emergency', src.Value));
place(emBox, 9, 2);

sensorDrop = uidropdown(cg, 'Items', K.sensorNames, 'Value', 'dust', 'ValueChangedFcn', @onSensorPick);
place(sensorDrop, 10, 1);
faultDrop = uidropdown(cg, 'Items', {'ok', 'frozen', 'failed'}, 'Value', 'ok', 'ValueChangedFcn', @onSensorFault);
place(faultDrop, 10, 2);

ackBtn = uibutton(cg, 'Text', 'Acknowledge all', 'ButtonPushedFcn', @(~, ~) queue('ackAll', []));
place(ackBtn, 11, 1);
resetBtn = uibutton(cg, 'Text', 'Reset', 'ButtonPushedFcn', @(~, ~) queue('reset', []));
place(resetBtn, 11, 2);

replaceBtn = uibutton(cg, 'Text', 'Replace filters', 'ButtonPushedFcn', @onReplace);
place(replaceBtn, 12, 1);
loadBtn = uibutton(cg, 'Text', 'Load filters 90 %', ...
    'ButtonPushedFcn', @(~, ~) queue('preloadFilters', 0.9));
place(loadBtn, 12, 2);

hintLabel = uilabel(cg, 'Text', 'Latched alarm: clear the cause, acknowledge, then reset.', ...
    'FontSize', 10, 'WordWrap', 'on');
place(hintLabel, 13, [1 2]);

place(uilabel(cg, 'Text', 'Active alarms', 'FontWeight', 'bold'), 14, [1 2]);
alarmList = uilistbox(cg, 'Items', {'No active alarms'}, 'FontSize', 11);
place(alarmList, 15, [1 2]);

% ---- Right side: drawing, readings, trends ---------------------------------
right = uigridlayout(root, [3 2]);
right.Layout.Row = 2; right.Layout.Column = 2;
right.RowHeight = {'1.2x', '1x', '1x'};
right.ColumnWidth = {'1.65x', '1x'};
right.Padding = [0 0 0 0];

labAx = uiaxes(right);
place(labAx, 1, 1);

kpiPanel = uipanel(right, 'Title', 'Readings (from simulated sensors)');
place(kpiPanel, 1, 2);
kpiNames = {'General airflow', 'Air changes', 'Hood face velocity', 'Hood airflow', ...
    'Room pressure', 'Dust', 'VOC index', 'Temperature', 'Fan speed', 'Fan power (model)', ...
    'Pre-filter loading (est.)', 'HEPA loading (est.)', 'Carbon saturation (est.)'};
nK = numel(kpiNames);
kg = uigridlayout(kpiPanel, [nK 2]);
kg.RowHeight = repmat({'1x'}, 1, nK);
kg.ColumnWidth = {'1.25x', '1x'};
kg.RowSpacing = 1; kg.Padding = [6 2 6 2];
kpiVal = cell(1, nK);
for r = 1:nK
    place(uilabel(kg, 'Text', kpiNames{r}, 'FontSize', 12), r, 1);
    kpiVal{r} = uilabel(kg, 'Text', '---', 'FontSize', 12, 'FontWeight', 'bold');
    place(kpiVal{r}, r, 2);
end

axFlow = uiaxes(right); place(axFlow, 2, 1);
axDp   = uiaxes(right); place(axDp, 2, 2);
axDust = uiaxes(right); place(axDust, 3, 1);
axPow  = uiaxes(right); place(axPow, 3, 2);

foot = uilabel(root, 'Text', ['Educational simulation. Not connected to equipment. ' ...
    'Not a safety controller. All values are simulated, not measured.'], ...
    'FontSize', 11, 'FontColor', [0.4 0.4 0.4]);
foot.Layout.Row = 3; foot.Layout.Column = [1 2];

% ---- Trend charts ----------------------------------------------------------
hold(axFlow, 'on');
lnGen = plot(axFlow, NaN, NaN, 'LineWidth', 1.5);
lnLev = plot(axFlow, NaN, NaN, 'LineWidth', 1.5);
lnTot = plot(axFlow, NaN, NaN, 'LineWidth', 1.5);
hold(axFlow, 'off');
title(axFlow, 'Airflow [m3/h]'); grid(axFlow, 'on');
legend(axFlow, {'General', 'Hood', 'Total'}, 'Location', 'northwest');

hold(axDp, 'on');
lnDp = plot(axDp, NaN, NaN, 'LineWidth', 1.5);
plot(axDp, [0 1e7], [cfg.pressureMinPa cfg.pressureMinPa], '--', 'Color', RED);
plot(axDp, [0 1e7], [cfg.pressureMaxPa cfg.pressureMaxPa], '--', 'Color', AMBER);
hold(axDp, 'off');
title(axDp, 'Room pressure [Pa]'); grid(axDp, 'on');
legend(axDp, {'Room', 'Lower limit', 'Upper limit'}, 'Location', 'southwest');

hold(axDust, 'on');
lnDust = plot(axDust, NaN, NaN, 'LineWidth', 1.5);
plot(axDust, [0 1e7], [cfg.dustWarn cfg.dustWarn], '--', 'Color', AMBER);
hold(axDust, 'off');
title(axDust, 'Room dust [mg/m3]'); grid(axDust, 'on');
legend(axDust, {'Dust', 'Demo warning'}, 'Location', 'northwest');

hold(axPow, 'on');
lnPow  = plot(axPow, NaN, NaN, 'LineWidth', 1.5);
lnBase = plot(axPow, NaN, NaN, '--', 'LineWidth', 1.2);
hold(axPow, 'off');
title(axPow, 'Fan power [kW]'); grid(axPow, 'on');
legend(axPow, {'Smart system', 'Constant-speed baseline'}, 'Location', 'southeast');

for ax = [axFlow, axDp, axDust, axPow, labAx]
    try
        ax.Toolbar.Visible = 'off';
        disableDefaultInteractivity(ax);
    catch
        % older releases: keep the default toolbar
    end
end

% ---- Laboratory drawing ----------------------------------------------------
hold(labAx, 'on');
labAx.XLim = [0 100]; labAx.YLim = [0 63];
labAx.DataAspectRatio = [1 1 1];
axis(labAx, 'off');
title(labAx, 'Laboratory (live)');

roomRect = rectangle(labAx, 'Position', [4 4 56 40], 'FaceColor', [0.97 0.97 0.97], ...
    'EdgeColor', DARK, 'LineWidth', 2);
txt(6, 41, 'Laboratory', 'FontWeight', 'bold');
crusherRect = rectangle(labAx, 'Position', [28 5 16 9], 'FaceColor', GREY, 'EdgeColor', DARK);
txt(36, 9.5, 'Crusher', 'HorizontalAlignment', 'center', 'Color', [1 1 1], 'FontWeight', 'bold');
hoodPatch = patch(labAx, [26 46 41 31], [17 17 23 23], GREY, 'EdgeColor', DARK);
txt(36, 20, 'Hood', 'HorizontalAlignment', 'center');
hoodValTxt = txt(47, 20, '', 'FontSize', 9);

hoodDuct = plot(labAx, [36 36], [23 52], 'Color', BLUE, 'LineWidth', 2);
damperRect = rectangle(labAx, 'Position', [34.5 33 3 3], 'FaceColor', GREY, 'EdgeColor', DARK);
txt(38.5, 34.5, 'damper', 'FontSize', 8);
rectangle(labAx, 'Position', [8 42.5 8 1.5], 'FaceColor', DARK, 'EdgeColor', DARK);
genDuct = plot(labAx, [12 12], [44 52], 'Color', BLUE, 'LineWidth', 2);
txt(17, 46.5, 'general exhaust', 'FontSize', 8);
header = plot(labAx, [12 64], [52 52], 'Color', BLUE, 'LineWidth', 3);

preRect  = rectangle(labAx, 'Position', [64 47 6 10], 'FaceColor', GREEN, 'EdgeColor', DARK);
carRect  = rectangle(labAx, 'Position', [71 47 6 10], 'FaceColor', GREEN, 'EdgeColor', DARK);
hepaRect = rectangle(labAx, 'Position', [78 47 6 10], 'FaceColor', GREEN, 'EdgeColor', DARK);
txt(67, 52, 'Pre', 'HorizontalAlignment', 'center', 'FontSize', 8);
txt(74, 52, 'C', 'HorizontalAlignment', 'center', 'FontSize', 8);
txt(81, 52, 'HEPA', 'HorizontalAlignment', 'center', 'FontSize', 7);
preTxt  = txt(67, 59, '', 'HorizontalAlignment', 'center', 'FontSize', 8);
carTxt  = txt(74, 59, '', 'HorizontalAlignment', 'center', 'FontSize', 8);
hepaTxt = txt(81, 59, '', 'HorizontalAlignment', 'center', 'FontSize', 8);
plot(labAx, [84 86], [52 52], 'Color', BLUE, 'LineWidth', 3);

fanCirc = rectangle(labAx, 'Position', [86 48 8 8], 'Curvature', [1 1], 'FaceColor', GREY, 'EdgeColor', DARK);
txt(90, 52, 'Fan', 'HorizontalAlignment', 'center', 'FontWeight', 'bold', 'Color', [1 1 1]);
fanTxt = txt(90, 44.5, '', 'HorizontalAlignment', 'center', 'FontSize', 9);
plot(labAx, [94 99.5], [52 52], 'Color', BLUE, 'LineWidth', 3);
txt(96.5, 55, 'out', 'HorizontalAlignment', 'center', 'FontSize', 8);

plot(labAx, [0 4], [26 26], 'Color', [0.3 0.7 0.9], 'LineWidth', 3);
txt(0.3, 29, 'supply', 'FontSize', 8);
doorLine = plot(labAx, [60 60], [7 17], 'Color', DARK, 'LineWidth', 6);
txt(61.5, 12, 'door', 'FontSize', 8);

dpTxt     = txt(6, 37, '', 'FontSize', 10);
dustTxt   = txt(6, 33.5, '', 'FontSize', 10);
tempTxt   = txt(6, 30, '', 'FontSize', 10);
peopleTxt = txt(6, 26.5, '', 'FontSize', 10);
hold(labAx, 'off');

% ---- Main loop -------------------------------------------------------------
tLast = tic;
tDraw = tic;
refresh();
while alive && isvalid(fig)
    elapsed = toc(tLast);
    tLast = tic;
    n = 0;
    if running
        acc = acc + min(elapsed, 0.25) * speed;
        n = floor(acc / cfg.dtS);
        acc = acc - n * cfg.dtS;
    elseif stepOnce
        n = 1;
        stepOnce = false;
    end
    for i = 1:n
        S = E.step(S, cfg, pending);
        pending = cell(0, 2);
        record();
    end
    if toc(tDraw) >= 0.2 || (~running && n > 0)
        refresh();
        tDraw = tic;
    end
    drawnow limitrate;
    pause(0.03);
end

% =========================================================================
% Nested functions
% =========================================================================

    function queue(name, value)
        pending(end + 1, :) = {name, value};
    end

    function place(h, row, col)
        h.Layout.Row = row;
        h.Layout.Column = col;
    end

    function h = txt(x, y, s, varargin)
        h = text(labAx, x, y, s, 'Interpreter', 'none', 'FontSize', 9, varargin{:});
    end

    function h = emptyHistory()
        h.t = []; h.qGen = []; h.qLev = []; h.qTot = [];
        h.dp = []; h.dust = []; h.pow = []; h.base = [];
    end

    function v = sv(i)
        % Sensor value if trustworthy, otherwise NaN.
        if S.sens.quality(i) == 0 && isfinite(S.sens.value(i))
            v = S.sens.value(i);
        else
            v = NaN;
        end
    end

    function [qGen, qLev, qTot] = measuredFlows()
        % General = measured total - measured hood branch (never double counted).
        qTot = sv(K.S_FLOW);
        hv = sv(K.S_HOODVEL);
        if isnan(hv)
            qLev = NaN;
        else
            qLev = max(0, hv) * area * 3600;
        end
        if isnan(qTot) || isnan(qLev)
            qGen = NaN;
        else
            qGen = max(0, qTot - qLev);
        end
        if ~isnan(qTot)
            qTot = max(0, qTot);
        end
    end

    function record()
        [qGen, qLev, qTot] = measuredFlows();
        H.t(end + 1)    = S.t;
        H.qGen(end + 1) = qGen;
        H.qLev(end + 1) = qLev;
        H.qTot(end + 1) = qTot;
        H.dp(end + 1)   = sv(K.S_ROOMDP);
        H.dust(end + 1) = sv(K.S_DUST);
        H.pow(end + 1)  = S.last.powerKw;
        H.base(end + 1) = S.baselinePowerKw;
        if numel(H.t) > maxN
            drop = numel(H.t) - maxN;
            names = fieldnames(H);
            for f = 1:numel(names)
                H.(names{f})(1:drop) = [];
            end
        end
    end

    function s = num(v, fmt, unit)
        if isnan(v)
            s = '---';
        else
            s = [sprintf(fmt, v), ' ', unit];
        end
    end

    function c = loadColor(x)
        if isnan(x)
            c = GREY;
        elseif x < 0.70
            c = GREEN;
        elseif x < cfg.filterMaintPct / 100
            c = AMBER;
        else
            c = RED;
        end
    end

    function refresh()
        if ~isvalid(fig)
            return
        end
        C = S.C;
        mode = C.mode;
        [qGen, qLev, qTot] = measuredFlows();
        hv   = sv(K.S_HOODVEL);
        dp   = sv(K.S_ROOMDP);
        dust = sv(K.S_DUST);
        voc  = sv(K.S_VOC);
        temp = sv(K.S_TEMP);
        fs   = sv(K.S_FANSPEED);
        hoodOpen = C.levDamperCmd > 0 || S.pl.levDamper > 0.02;

        % Status bar.
        modeLabel.Text = strrep(K.modeNames{mode}, '_', ' ');
        modeLabel.BackgroundColor = modeColor(mode, :);
        reasonLabel.Text = modeText{mode};
        if C.crusherRunning
            crusherLabel.Text = 'Crusher: RUNNING (simulated start permission granted)';
        elseif C.startLockout
            crusherLabel.Text = 'Crusher: start blocked - untick the request, then request again';
        elseif S.U.crusherRequest
            crusherLabel.Text = 'Crusher: requested - waiting until extraction is proven';
        else
            crusherLabel.Text = 'Crusher: stopped';
        end
        if running
            state = sprintf('running %gx', speed);
        else
            state = 'PAUSED';
        end
        timeLabel.Text = sprintf('Sim time %02d:%02d  (%s)', floor(S.t / 60), floor(mod(S.t, 60)), state);
        active = find(S.A.active);
        nCrit = sum(K.critical(active));
        alarmLabel.Text = sprintf('Active alarms: %d  (critical %d)', numel(active), nCrit);
        if nCrit > 0
            alarmLabel.FontColor = RED;
        elseif ~isempty(active)
            alarmLabel.FontColor = AMBER;
        else
            alarmLabel.FontColor = DARK;
        end
        pct = P.savingsPercent(S.baselineKwh, S.smartKwh);
        energyLabel.Text = {sprintf('Energy, smart:     %.4f kWh', S.smartKwh); ...
            sprintf('Energy, baseline: %.4f kWh', S.baselineKwh); ...
            ['Difference: ', num(pct, '%.1f', '% (this run)')]};

        % Readings.
        setKpi(1, num(qGen, '%.0f', 'm3/h'), qGen < 0.9 * C.genSetpointM3h);
        setKpi(2, num(qGen / cfg.roomVolumeM3, '%.1f', '1/h'), false);
        setKpi(3, num(hv, '%.2f', 'm/s'), hoodOpen && hv < 0.9 * cfg.hoodVelocityTarget);
        setKpi(4, num(qLev, '%.0f', 'm3/h'), false);
        setKpi(5, num(dp, '%.1f', 'Pa'), ~isnan(dp) && ~P.pressureInRange(dp, cfg.pressureMinPa, cfg.pressureMaxPa));
        setKpi(6, num(dust, '%.2f', 'mg/m3'), dust > cfg.dustWarn);
        setKpi(7, num(voc, '%.1f', ''), voc > cfg.vocWarn);
        setKpi(8, num(temp, '%.1f', 'degC'), temp > cfg.tempWarn);
        setKpi(9, num(fs * 100, '%.0f', '%'), false);
        setKpi(10, num(S.last.powerKw, '%.2f', 'kW'), false);
        setKpi(11, num(C.filterEstPre * 100, '%.0f', '%'), C.filterEstPre * 100 >= cfg.filterMaintPct);
        setKpi(12, num(C.filterEstHepa * 100, '%.0f', '%'), C.filterEstHepa * 100 >= cfg.filterMaintPct);
        setKpi(13, num(S.pl.carbonSat * 100, '%.0f', '%'), S.pl.carbonSat * 100 >= cfg.filterMaintPct);

        % Alarm list.
        if isempty(active)
            alarmList.Items = {'No active alarms'};
        else
            items = cell(1, numel(active));
            for a = 1:numel(active)
                j = active(a);
                if K.critical(j)
                    sev = 'CRIT';
                else
                    sev = 'WARN';
                end
                if ~S.A.acked(j)
                    note = 'not acknowledged';
                elseif K.latching(j) && ~S.A.cond(j)
                    note = 'cause gone - press Reset';
                elseif K.latching(j)
                    note = 'acknowledged, cause present';
                else
                    note = 'acknowledged';
                end
                items{a} = sprintf('%s  %s  (%s)', sev, K.alarmNames{j}, note);
            end
            alarmList.Items = items;
        end

        % Laboratory drawing.
        f = 0;
        if ~isnan(dust)
            f = min(1, dust / cfg.dustCrit);
        end
        roomRect.FaceColor = (1 - f) * [0.97 0.97 0.97] + f * [0.80 0.66 0.45];
        if C.crusherRunning
            crusherRect.FaceColor = [0.90 0.50 0.15];
        elseif S.U.crusherRequest
            crusherRect.FaceColor = AMBER;
        else
            crusherRect.FaceColor = GREY;
        end
        if ~hoodOpen
            hoodPatch.FaceColor = GREY;
        elseif isnan(hv)
            hoodPatch.FaceColor = GREY;
        elseif hv >= 0.9 * cfg.hoodVelocityTarget
            hoodPatch.FaceColor = GREEN;
        else
            hoodPatch.FaceColor = RED;
        end
        hoodValTxt.String = ['v = ', num(hv, '%.2f', 'm/s')];
        damperRect.FaceColor = (1 - S.pl.levDamper) * GREY + S.pl.levDamper * GREEN;
        hoodDuct.LineWidth = max(0.5, 0.5 + 6 * S.last.qLev / 1000);
        genDuct.LineWidth  = max(0.5, 0.5 + 6 * S.last.qGeneral / 1500);
        header.LineWidth   = max(0.5, 0.5 + 6 * S.last.qTotal / 2500);
        preRect.FaceColor  = loadColor(C.filterEstPre);
        hepaRect.FaceColor = loadColor(C.filterEstHepa);
        carRect.FaceColor  = loadColor(S.pl.carbonSat);
        preTxt.String  = num(C.filterEstPre * 100, '%.0f', '%');
        carTxt.String  = num(S.pl.carbonSat * 100, '%.0f', '%');
        hepaTxt.String = num(C.filterEstHepa * 100, '%.0f', '%');
        if S.U.fanFault || S.A.active(K.A_FAN_FAIL)
            fanCirc.FaceColor = RED;
        elseif S.pl.fanSpeed > 0.02
            fanCirc.FaceColor = GREEN;
        else
            fanCirc.FaceColor = GREY;
        end
        fanTxt.String = sprintf('%s  %s', num(fs * 100, '%.0f', '%'), num(S.last.powerKw, '%.2f', 'kW'));
        if S.U.doorOpen
            doorLine.Color = RED;
        else
            doorLine.Color = DARK;
        end
        dpTxt.String     = ['Room pressure: ', num(dp, '%.1f', 'Pa')];
        dustTxt.String   = ['Dust: ', num(dust, '%.2f', 'mg/m3')];
        tempTxt.String   = ['Temperature: ', num(temp, '%.1f', 'degC')];
        peopleTxt.String = sprintf('People: %d', S.U.occupants);

        % Trends.
        set(lnGen, 'XData', H.t, 'YData', H.qGen);
        set(lnLev, 'XData', H.t, 'YData', H.qLev);
        set(lnTot, 'XData', H.t, 'YData', H.qTot);
        set(lnDp, 'XData', H.t, 'YData', H.dp);
        set(lnDust, 'XData', H.t, 'YData', H.dust);
        set(lnPow, 'XData', H.t, 'YData', H.pow);
        set(lnBase, 'XData', H.t, 'YData', H.base);
        x0 = max(0, S.t - windowS);
        lim = [x0, x0 + windowS];
        axFlow.XLim = lim; axDp.XLim = lim; axDust.XLim = lim; axPow.XLim = lim;
        axDust.YLim = [0, max([cfg.dustWarn * 1.25, H.dust * 1.1, 0.1])];
        axPow.YLim  = [0, max([S.baselinePowerKw * 1.25, H.pow * 1.1, 0.1])];
    end

    function setKpi(i, s, bad)
        kpiVal{i}.Text = s;
        if bad
            kpiVal{i}.FontColor = RED;
        else
            kpiVal{i}.FontColor = DARK;
        end
    end

% ---- Callbacks ---------------------------------------------------------------

    function onRun(~, ~)
        running = ~running;
        if running
            runBtn.Text = 'Pause';
            stepBtn.Enable = 'off';
            tLast = tic;
        else
            runBtn.Text = 'Run';
            stepBtn.Enable = 'on';
        end
        refresh();
    end

    function onStep(~, ~)
        stepOnce = true;
    end

    function onSpeed(src, ~)
        speed = str2double(strrep(src.Value, 'x', ''));
    end

    function onRestart(~, ~)
        S = E.init(cfg, noiseBox.Value);
        pending = cell(0, 2);
        H = emptyHistory();
        acc = 0;
        occSpin.Value = 0;  crusherBox.Value = false; dustSpin.Value = 1; ductSpin.Value = 0;
        doorBox.Value = false; fanBox.Value = false; emBox.Value = false; faultDrop.Value = 'ok';
        refresh();
    end

    function onSensorPick(src, ~)
        idx = find(strcmp(K.sensorNames, src.Value), 1);
        names = {'ok', 'frozen', 'failed'};
        faultDrop.Value = names{S.U.sensorFaults(idx) + 1};
    end

    function onSensorFault(src, ~)
        queue('sensorFault', {sensorDrop.Value, src.Value});
    end

    function onReplace(~, ~)
        if S.C.crusherRunning
            uialert(fig, 'Filters cannot be replaced while the crusher runs. Stop the crusher first.', ...
                'Replacement refused');
            return
        end
        queue('replaceFilter', 'prefilter');
        queue('replaceFilter', 'hepa');
        queue('replaceFilter', 'carbon');
    end

    function onClose(~, ~)
        alive = false;
        delete(fig);
    end
end
