%AEROVENT_DEMO Simulate one working day (07:00-17:00) and plot six panels.
%
%   Run:   aerovent_demo
%
%   Daily schedule (edit the "events" list below to change it):
%     08:00        staff arrive (motion detected)
%     09:00-09:40  crusher batch 1
%     10:30-11:15  crusher batch 2
%     12:05-12:30  lunch break, room empty
%     13:00-13:45  crusher batch 3
%     14:30-15:00  crusher batch 4
%     16:00        staff leave
%
%   Panels:
%     1. Inputs: motion sensor and crusher
%     2. VFD output (fan speed) with the standby speed dashed
%     3. Exhaust vs supply air with the general ventilation target Q1 = V x ACH
%     4. Dust concentration with the demo warning threshold
%     5. Room pressure with the -5 to -12 Pa band
%     6. Fan power: smart VFD vs constant speed
%
%   Every curve is a result of the model run (aerovent_run), never preset.
%   Simulating 10 hours takes about half a minute.
%
%   Educational simulator only. All numbers are simulated, not measured.

cfg = aerovent_config();
P   = aerovent_physics();

startHour = 7;
endHour   = 17;
h = @(clock) (clock - startHour) * 3600;   % clock time [h] -> simulation time [s]

events = {
    h(8.00),  'occupants',      2
    h(9.00),  'crusherRequest', true
    h(9 + 40/60),  'crusherRequest', false
    h(10.50), 'crusherRequest', true
    h(11.25), 'crusherRequest', false
    h(12 + 5/60),  'occupants', 0
    h(12.50), 'occupants',      2
    h(13.00), 'crusherRequest', true
    h(13.75), 'crusherRequest', false
    h(14.50), 'crusherRequest', true
    h(15.00), 'crusherRequest', false
    h(16.00), 'occupants',      0
    };

fprintf('Simulating %02d:00-%02d:00 (%d steps of %.1f s)...\n', startHour, endHour, ...
    round((endHour - startHour) * 3600 / cfg.dtS), cfg.dtS);
out = aerovent_run(cfg, events, (endHour - startHour) * 3600, true);

% Plot one point every 10 s (the model still runs every 0.5 s).
k  = 1:20:numel(out.t);
th = startHour + out.t(k) / 3600;

% Fan speed the controller asks for in standby (room empty, hood closed).
qStandby = P.totalFlowForGeneral(P.requiredGeneralAirflow(cfg.roomVolumeM3, cfg.achStandby), 0, cfg);
standbyPct = 100 * qStandby / cfg.fanRatedFlowM3h;
q1 = P.requiredGeneralAirflow(cfg.roomVolumeM3, cfg.achTarget);

fig = figure('Name', 'AEROVENT - one working day (simulated)', 'Color', 'w', 'Position', [60 60 1300 820]);
lw = 1.6;
xl = [startHour endHour];

% 1. Inputs.
ax1 = subplot(3, 2, 1);
plot(th, 2 * out.crusherRunning(k), 'Color', [0.90 0.50 0.10], 'LineWidth', lw); hold on;
plot(th, 1 * out.motion(k), 'b', 'LineWidth', lw); hold off;
set(ax1, 'YTick', [0 1 2], 'YTickLabel', {'Off', 'Motion', 'Crusher'});
ylim([-0.1 2.4]); xlim(xl); grid on;
title('Inputs: motion sensor & crusher'); xlabel('Time [h]');
legend('Crusher ON', 'Motion detected', 'Location', 'northeast');

% 2. VFD output.
subplot(3, 2, 2);
plot(th, 100 * out.fanSpeed(k), 'r', 'LineWidth', lw); hold on;
plot(xl, [standbyPct standbyPct], 'k--', 'LineWidth', 1.2); hold off;
ylim([0 105]); xlim(xl); grid on;
title(sprintf('VFD output (dashed = standby %.0f %%)', standbyPct));
xlabel('Time [h]'); ylabel('VFD speed [%]');

% 3. Exhaust vs supply.
subplot(3, 2, 3);
plot(th, out.qTotal(k), 'b', 'LineWidth', lw); hold on;
plot(th, out.qSupply(k), 'g--', 'LineWidth', lw);
plot(xl, [q1 q1], 'k:', 'LineWidth', 1.2); hold off;
xlim(xl); ylim([0, max(3000, 1.1 * max(out.qTotal))]); grid on;
title('Exhaust vs supply air'); xlabel('Time [h]'); ylabel('Airflow [m^3/h]');
legend('Exhaust', 'Supply', sprintf('Q_1 = %.0f m^3/h', q1), 'Location', 'northeast');

% 4. Dust.
subplot(3, 2, 4);
plot(th, out.dust(k), 'm', 'LineWidth', lw); hold on;
plot(xl, [cfg.dustWarn cfg.dustWarn], 'r--', 'LineWidth', 1.2);
plot(xl, 0.5 * [cfg.dustWarn cfg.dustWarn], 'g:', 'LineWidth', 1.2); hold off;
xlim(xl); ylim([0, max(1.05 * cfg.dustWarn, 1.1 * max(out.dust))]); grid on;
title('Dust concentration in lab'); xlabel('Time [h]'); ylabel('Dust [mg/m^3]');
legend('Dust', 'Warning (boost starts)', 'Purge holds above', 'Location', 'northeast');

% 5. Room pressure.
subplot(3, 2, 5);
plot(th, out.roomDp(k), 'b', 'LineWidth', lw); hold on;
plot(xl, [cfg.pressureMaxPa cfg.pressureMaxPa], 'r--', 'LineWidth', 1.2);
plot(xl, [cfg.pressureMinPa cfg.pressureMinPa], 'r--', 'LineWidth', 1.2); hold off;
xlim(xl); ylim([min(-15, min(out.roomDp(k)) - 1), 0]); grid on;
title(sprintf('Negative pressure (band %g to %g Pa)', cfg.pressureMaxPa, cfg.pressureMinPa));
xlabel('Time [h]'); ylabel('\DeltaP room [Pa]');

% 6. Fan power.
subplot(3, 2, 6);
plot(th, out.powerKw(k), 'r', 'LineWidth', lw); hold on;
plot(th, out.baselinePowerKw(k), 'k--', 'LineWidth', 1.6); hold off;
xlim(xl); ylim([0, 1.15 * max([out.powerKw; out.baselinePowerKw])]); grid on;
title('Fan power: smart vs constant'); xlabel('Time [h]'); ylabel('Fan power [kW]');
legend('Smart VFD', sprintf('Constant speed (%g %%)', cfg.baselineSpeedPct), 'Location', 'northeast');

% Summary of the run.
fprintf('\nAEROVENT - one working day (simulated)\n');
fprintf('  Smart system energy : %.2f kWh\n', out.summary.smartKwh);
fprintf('  Constant-speed fan  : %.2f kWh (%g %% speed all day)\n', out.summary.baselineKwh, cfg.baselineSpeedPct);
fprintf('  Difference          : %.1f %% (result of this run only)\n', out.summary.savingsPercent);
fprintf('  Peak dust           : %.2f mg/m3 (demo warning %g)\n', max(out.dust), cfg.dustWarn);
fprintf('  Room pressure       : %.1f to %.1f Pa\n', min(out.roomDp), max(out.roomDp));
fprintf('  Time outside band   : %.0f s\n', cfg.dtS * sum(out.roomDp < cfg.pressureMinPa | out.roomDp > cfg.pressureMaxPa));
fprintf('  Alarms raised       : %d\n', sum(out.alarms.count));
fprintf('  Final state         : %s\n\n', out.summary.finalMode);
