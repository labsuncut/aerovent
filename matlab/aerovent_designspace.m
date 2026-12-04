function results = aerovent_designspace()
%AEROVENT_DESIGNSPACE Design-space study: dust exposure vs energy, as 3D surfaces.
%
%   Run:   aerovent_designspace
%
%   Runs the full simulation (aerovent_run) 49 times, once for every
%   combination of
%     - hood face-velocity target   0.75 ... 3.0 m/s  (source design value: 2.0)
%     - crusher dust emission        200 ... 2000 mg/min (assumed value: 600)
%   Each run: one person in the room, crusher started at 10 s, 600 s simulated,
%   ideal sensors. The last 150 s (crusher running) are averaged.
%
%   Plots, as 3D surfaces:
%     1. room dust concentration      - what escapes the hood
%     2. fan power                    - what the capture costs
%     3. dust vs power trade-off      - every design as one point
%   The plane in plot 1 is the demo warning threshold. Above it the
%   controller switches to elevated demand and boosts ventilation, which is
%   why the dust surface flattens there while fan power steps up.
%
%   Takes about a minute. Returns a struct with the grids.
%
%   Every value is a model result with assumed parameters, not a measurement.

cfg0 = aerovent_config();
vList = linspace(0.75, 3.0, 7);     % hood face-velocity target [m/s]
gList = linspace(200, 2000, 7);     % crusher dust emission [mg/min]
nV = numel(vList); nG = numel(gList);

dust    = NaN(nG, nV);
powerKw = NaN(nG, nV);
elev    = false(nG, nV);
events  = {0, 'occupants', 1; 10, 'crusherRequest', true};

fprintf('Design-space study: %d simulations of 600 s each...\n', nV * nG);
t0 = tic;
for i = 1:nV
    for j = 1:nG
        cfg = cfg0;
        cfg.hoodVelocityTarget = vList(i);
        cfg.dustGenMgPerMin = gList(j);
        out = aerovent_run(cfg, events, 600, false);
        last = out.t > 450;
        if all(out.crusherRunning(last))   % only count runs where extraction was proven
            dust(j, i)    = mean(out.dust(last));
            powerKw(j, i) = mean(out.powerKw(last));
            elev(j, i)    = any(out.mode(last) == 6);   % ELEVATED
        end
    end
    fprintf('  %d of %d hood velocities done (%.0f s)\n', i, nV, toc(t0));
end

[V, G] = meshgrid(vList, gList);

figure('Name', 'AEROVENT - design space (simulated)', 'Color', 'w', 'Position', [60 60 1450 560]);

% 1. Room dust.
subplot(1, 3, 1);
surf(V, G, dust, 'FaceAlpha', 0.95, 'EdgeColor', [0.3 0.3 0.3]); hold on;
surf(V, G, cfg0.dustWarn * ones(size(V)), 'FaceColor', [0.9 0.2 0.2], 'FaceAlpha', 0.18, 'EdgeColor', 'none');
plot3(cfg0.hoodVelocityTarget, cfg0.dustGenMgPerMin, ...
    interp2(V, G, dust, cfg0.hoodVelocityTarget, cfg0.dustGenMgPerMin), ...
    'kp', 'MarkerSize', 16, 'MarkerFaceColor', 'y');
hold off;
xlabel('Hood face velocity [m/s]'); ylabel('Dust emission [mg/min]'); zlabel('Room dust [mg/m^3]');
title({'Room dust while crushing', 'red plane = demo warning (controller boosts above it)'});
colormap(gca, parula); shading faceted; grid on; view(-130, 28);

% 2. Fan power.
subplot(1, 3, 2);
surf(V, G, powerKw, 'FaceAlpha', 0.95, 'EdgeColor', [0.3 0.3 0.3]); hold on;
plot3(cfg0.hoodVelocityTarget, cfg0.dustGenMgPerMin, ...
    interp2(V, G, powerKw, cfg0.hoodVelocityTarget, cfg0.dustGenMgPerMin), ...
    'kp', 'MarkerSize', 16, 'MarkerFaceColor', 'y');
hold off;
xlabel('Hood face velocity [m/s]'); ylabel('Dust emission [mg/min]'); zlabel('Fan power [kW]');
title({'Fan power while crushing', 'star = design point (2.0 m/s, 600 mg/min)'});
colormap(gca, hot); grid on; view(-130, 28);

% 3. Trade-off.
subplot(1, 3, 3);
scatter3(powerKw(:), dust(:), V(:), 70, G(:), 'filled'); hold on;
plot3(xlim, [cfg0.dustWarn cfg0.dustWarn], [min(vList) min(vList)], 'r--', 'LineWidth', 1.5);
hold off;
xlabel('Fan power [kW]'); ylabel('Room dust [mg/m^3]'); zlabel('Hood velocity [m/s]');
title({'Trade-off: every design is one point', 'colour = dust emission [mg/min]'});
cb = colorbar; cb.Label.String = 'Dust emission [mg/min]';
grid on; view(-35, 22);

sgtitle('AEROVENT design space - 49 simulations, model results with assumed parameters (not measured)');

fprintf('\nDesign point (%.1f m/s, %.0f mg/min): dust %.2f mg/m3, fan %.2f kW\n', ...
    cfg0.hoodVelocityTarget, cfg0.dustGenMgPerMin, ...
    interp2(V, G, dust, cfg0.hoodVelocityTarget, cfg0.dustGenMgPerMin), ...
    interp2(V, G, powerKw, cfg0.hoodVelocityTarget, cfg0.dustGenMgPerMin));
fprintf('Runs where the controller had to boost ventilation: %d of %d\n', sum(elev(:)), numel(elev));
fprintf('Total time: %.0f s\n\n', toc(t0));

if nargout > 0
    results = struct('hoodVelocity', V, 'dustEmission', G, 'dust', dust, 'powerKw', powerKw, 'elevated', elev);
end
end
