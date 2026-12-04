%AEROVENT_DEMO Run one crusher cycle and plot the results.
%
%   Run:   aerovent_demo
%
%   Scenario "Normal crusher operation" of the web application:
%   start-up, one person enters, crusher start request, pre-start proving,
%   crushing with hood extraction, crusher stop, purge.
%
%   Educational simulator only. All numbers are simulated, not measured.

cfg = aerovent_config();

events = {
    8,   'occupants',      1
    25,  'crusherRequest', true
    200, 'crusherRequest', false
    };

out = aerovent_run(cfg, events, 400, true);

fprintf('\nAEROVENT demo - normal crusher operation (simulated)\n');
fprintf('  Simulated time        : %.0f s\n', out.summary.simulatedSeconds);
fprintf('  Final operating state : %s\n', out.summary.finalMode);
fprintf('  Smart system energy   : %.4f kWh\n', out.summary.smartKwh);
fprintf('  Baseline energy       : %.4f kWh (constant %.0f %% speed)\n', out.summary.baselineKwh, cfg.baselineSpeedPct);
fprintf('  Difference            : %.1f %% (result of this run only)\n', out.summary.savingsPercent);
fprintf('  Peak dust             : %.2f mg/m3\n', max(out.dust));
fprintf('  Alarms raised         : %d\n\n', sum(out.alarms.count));

figure('Name', 'AEROVENT demo (simulated)');

subplot(3, 2, 1);
plot(out.t, out.qGeneral, out.t, out.qLev, out.t, out.qTotal);
legend('General', 'Hood', 'Total', 'Location', 'best');
xlabel('Time [s]'); ylabel('Airflow [m^3/h]'); title('Airflow'); grid on;

subplot(3, 2, 2);
plot(out.t, out.roomDp);
hold on;
plot([out.t(1), out.t(end)], [cfg.pressureMinPa, cfg.pressureMinPa], '--');
plot([out.t(1), out.t(end)], [cfg.pressureMaxPa, cfg.pressureMaxPa], '--');
hold off;
legend('Room pressure', 'Lower limit', 'Upper limit', 'Location', 'best');
xlabel('Time [s]'); ylabel('Pressure [Pa]'); title('Room differential pressure'); grid on;

subplot(3, 2, 3);
plot(out.t, out.hoodVel);
hold on;
plot([out.t(1), out.t(end)], [cfg.hoodVelocityTarget, cfg.hoodVelocityTarget], '--');
hold off;
legend('Face velocity', 'Target', 'Location', 'best');
xlabel('Time [s]'); ylabel('Velocity [m/s]'); title('Hood face velocity'); grid on;

subplot(3, 2, 4);
plot(out.t, out.dust);
hold on;
plot([out.t(1), out.t(end)], [cfg.dustWarn, cfg.dustWarn], '--');
hold off;
legend('Dust', 'Demo warning threshold', 'Location', 'best');
xlabel('Time [s]'); ylabel('Dust [mg/m^3]'); title('Room dust concentration'); grid on;

subplot(3, 2, 5);
plot(out.t, out.powerKw, out.t, out.baselinePowerKw, '--');
legend('Smart system', 'Constant-speed baseline', 'Location', 'best');
xlabel('Time [s]'); ylabel('Power [kW]'); title('Fan power'); grid on;

subplot(3, 2, 6);
stairs(out.t, out.mode);
set(gca, 'YTick', 1:numel(out.modeNames), 'YTickLabel', strrep(out.modeNames, '_', ' '));
ylim([0.5, numel(out.modeNames) + 0.5]);
xlabel('Time [s]'); title('Operating state'); grid on;
