function aerovent_3d(mode)
%AEROVENT_3D Live 3D digital twin of the AEROVENT laboratory.
%
%   aerovent_3d          plays a scripted show (start-up, crusher batch,
%                        dusty sample, purge, fan failure, recovery), then
%                        keeps running so you can play with it
%   aerovent_3d('free')  starts with no script
%
%   The 3D scene is driven live by the same engine as aerovent_run,
%   aerovent_live and aerovent_check (aerovent_engine.m):
%     - fan blades spin at the simulated fan speed
%     - air particles move through the ducts at a speed set by the
%       simulated airflow, separately for the hood and the general exhaust
%     - dust particles in the room: their number follows the simulated room
%       dust concentration
%     - dust captured at the hood rises into the duct while the crusher runs
%     - filters change colour with their loading, the hood with its face
%       velocity, the floor ring with the operating state
%     - people, crusher, door and fan follow the simulated inputs
%
%   Mouse:  drag to rotate, scroll to zoom (press O first to stop the orbit).
%   Keys (click the figure first):
%     space  pause / run          + / -  faster / slower      O  orbit on / off
%     C  crusher start request    X  dusty sample (x8)        P / L  person in / out
%     D  door                     F  fan failure              E  emergency stop
%     A  acknowledge alarms       R  reset                    S  restart the show
%   Pressing a control key ends the scripted show and hands control to you.
%
%   The dust model is well mixed (one concentration for the whole room), so
%   the dust particles are placed at random: their NUMBER carries the
%   information, not their position. Particle motion is illustrative.
%
%   Educational simulation only. Not connected to equipment, not a safety
%   controller, no compliance claim. All values are simulated.

if nargin < 1
    mode = 'show';
end

cfg  = aerovent_config();
P    = aerovent_physics();
E    = aerovent_engine();
K    = E.constants();
area = P.hoodOpeningArea(cfg.hoodWidthM, cfg.hoodDepthM);

% ---- Scripted show (same sequence as the MATLAB check run) -----------------
show = {
    0,   '',                  [],    'Start-up self-test: the fan ramps up, the controller proves airflow, pressure and fan feedback'
    8,   'occupants',         1,     'A person enters: motion detected, general ventilation rises to 12 air changes per hour'
    25,  'crusherRequest',    true,  'Crusher requested: hood damper opens, fan ramps up, start waits until extraction is proven'
    70,  'dustGenMultiplier', 8,     'Dusty sample (x8): more dust escapes the hood, room concentration climbs'
    200, 'dustGenMultiplier', 1,     'Sample back to normal: elevated ventilation holds until dust stays low'
    260, 'crusherRequest',    false, 'Crusher stopped: purge keeps the hood and ventilation running to clear the room'
    420, 'fanFault',          true,  'FAN FAILURE: the fan coasts down, airflow is lost, critical alarms latch'
    450, 'fanFault',          false, 'Fan repaired: airflow returns, but the alarms stay latched'
    500, 'ackAll',            [],    'Operator acknowledges the alarms (acknowledging does not clear them)'
    505, 'reset',             [],    'Operator resets: causes are gone and acknowledged, so the system recovers'
    560, 'occupants',         0,     'Person leaves: after the unoccupied delay the room drops to standby ventilation'
    700, '',                  [],    'Show finished - your turn: use the keys listed below'
    };
scripted = ~strcmpi(mode, 'free');

% ---- Simulation state -------------------------------------------------------
S        = E.init(cfg, true);
cursor   = 1;
pending  = cell(0, 2);
note     = 'Free play: use the keys listed below';
running  = true;
alive    = true;
orbit    = true;
speed    = 10;            % simulated seconds per real second
acc      = 0;
fanAngle = 0;
doorAngle = 0;

GREEN = [0.20 0.65 0.30]; AMBER = [0.95 0.62 0.10]; RED = [0.88 0.18 0.18];
GREY  = [0.60 0.62 0.65]; BLUE  = [0.15 0.45 0.80]; STEEL = [0.72 0.75 0.78];
DUSTC = [0.55 0.38 0.20];
modeColor = [BLUE; GREEN; GREEN; BLUE; GREEN; AMBER; BLUE; AMBER; RED; RED; BLUE];

% ---- Geometry (metres). Room 6.25 x 5 x 3.2 m = 100 m3 ---------------------
Lx = 6.25; Ly = 5.0; Lz = 3.2;
ductZ = 3.6; ductY = 3.9;
hoodX = 3.1; genX = 1.0;

fig = figure('Name', 'AEROVENT - 3D live digital twin (simulated)', 'Color', [0.97 0.97 0.98], ...
    'Position', [40 40 1400 860], 'NumberTitle', 'off');
fig.CloseRequestFcn = @onClose;
fig.WindowKeyPressFcn = @onKey;

ax = axes(fig, 'Position', [0.20 0.07 0.80 0.86]);
hold(ax, 'on');
axis(ax, 'equal'); axis(ax, 'off'); axis(ax, 'vis3d');
ax.XLim = [-1.8 10.8]; ax.YLim = [-1.2 5.8]; ax.ZLim = [0 5.4];
camproj(ax, 'perspective');
view(ax, -38, 24);

% Floor, walls, ceiling.
box3(ax, [0 Lx], [0 Ly], [-0.05 0], [0.86 0.86 0.84], 1, 'none');
wallAlpha = 0.07;
patch(ax, [0 Lx Lx 0], [Ly Ly Ly Ly], [0 0 Lz Lz], [0.75 0.82 0.90], 'FaceAlpha', wallAlpha, 'EdgeColor', 'none');
patch(ax, [0 0 0 0], [0 Ly Ly 0], [0 0 Lz Lz], [0.75 0.82 0.90], 'FaceAlpha', wallAlpha, 'EdgeColor', 'none');
patch(ax, [Lx Lx Lx Lx], [0 Ly Ly 0], [0 0 Lz Lz], [0.75 0.82 0.90], 'FaceAlpha', wallAlpha, 'EdgeColor', 'none');
patch(ax, [0 4.5 4.5 0], [0 0 0 0], [0 0 Lz Lz], [0.75 0.82 0.90], 'FaceAlpha', wallAlpha, 'EdgeColor', 'none');
patch(ax, [5.4 Lx Lx 5.4], [0 0 0 0], [0 0 Lz Lz], [0.75 0.82 0.90], 'FaceAlpha', wallAlpha, 'EdgeColor', 'none');
patch(ax, [4.5 5.4 5.4 4.5], [0 0 0 0], [2.1 2.1 Lz Lz], [0.75 0.82 0.90], 'FaceAlpha', wallAlpha, 'EdgeColor', 'none');
patch(ax, [0 Lx Lx 0], [0 0 Ly Ly], [Lz Lz Lz Lz], [0.75 0.82 0.90], 'FaceAlpha', 0.04, 'EdgeColor', 'none');
edges = [0 0 0; Lx 0 0; Lx Ly 0; 0 Ly 0; 0 0 0; 0 0 Lz; Lx 0 Lz; Lx Ly Lz; 0 Ly Lz; 0 0 Lz; ...
    NaN NaN NaN; Lx 0 0; Lx 0 Lz; NaN NaN NaN; Lx Ly 0; Lx Ly Lz; NaN NaN NaN; 0 Ly 0; 0 Ly Lz];
plot3(ax, edges(:, 1), edges(:, 2), edges(:, 3), '-', 'Color', [0.35 0.40 0.45], 'LineWidth', 1.2);
ring = plot3(ax, [0.15 Lx-0.15 Lx-0.15 0.15 0.15], [0.15 0.15 Ly-0.15 Ly-0.15 0.15], 0.02 * ones(1, 5), ...
    '-', 'LineWidth', 5, 'Color', BLUE);

% Bench and crusher.
box3(ax, [2.3 3.9], [3.4 4.4], [0 0.75], [0.55 0.50 0.45], 1, [0.3 0.3 0.3]);
crusherBase = [2.75 3.45; 3.65 4.15; 0.75 1.25];
crusher = box3(ax, crusherBase(1, :), crusherBase(2, :), crusherBase(3, :), GREY, 1, [0.25 0.25 0.25]);
crusherV0 = crusher.Vertices;
box3(ax, [2.95 3.25], [3.75 4.05], [1.25 1.42], [0.35 0.35 0.35], 1, 'none');   % feed chute

% Hood (canopy over the crusher) and its duct.
hb = [2.55 3.55 1.70; 3.65 3.55 1.70; 3.65 4.30 1.70; 2.55 4.30 1.70];
ht = [2.95 3.75 2.15; 3.25 3.75 2.15; 3.25 4.05 2.15; 2.95 4.05 2.15];
hood = patch(ax, 'Vertices', [hb; ht], 'Faces', [1 2 6 5; 2 3 7 6; 3 4 8 7; 4 1 5 8], ...
    'FaceColor', GREY, 'FaceAlpha', 0.75, 'EdgeColor', [0.25 0.25 0.25]);
damper = box3(ax, [hoodX-0.16 hoodX+0.16], [ductY-0.16 ductY+0.16], [2.75 2.82], GREY, 1, [0.2 0.2 0.2]);

ductColor = [0.70 0.74 0.80]; ductAlpha = 0.30; rD = 0.13;
tube3(ax, [hoodX ductY 2.15], [hoodX ductY ductZ], rD, ductColor, ductAlpha);
tube3(ax, [genX ductY Lz], [genX ductY ductZ], rD, ductColor, ductAlpha);
tube3(ax, [genX-rD ductY ductZ], [7.0 ductY ductZ], rD, ductColor, ductAlpha);
box3(ax, [genX-0.3 genX+0.3], [ductY-0.3 ductY+0.3], [Lz-0.03 Lz], [0.3 0.3 0.3], 1, 'none');   % ceiling grille

% Filter bank, fan, stack (outside the room, on the roof line).
fy = [3.45 4.35]; fz = [3.15 4.05];
preBox  = box3(ax, [7.0 7.6], fy, fz, GREEN, 0.85, [0.2 0.2 0.2]);
carBox  = box3(ax, [7.7 8.3], fy, fz, GREEN, 0.85, [0.2 0.2 0.2]);
hepaBox = box3(ax, [8.4 9.0], fy, fz, GREEN, 0.85, [0.2 0.2 0.2]);
tube3(ax, [7.6 ductY ductZ], [7.7 ductY ductZ], rD, ductColor, ductAlpha);
tube3(ax, [8.3 ductY ductZ], [8.4 ductY ductZ], rD, ductColor, ductAlpha);
tube3(ax, [9.0 ductY ductZ], [9.2 ductY ductZ], rD, ductColor, ductAlpha);
fanHousing = tube3(ax, [9.2 ductY ductZ], [9.8 ductY ductZ], 0.47, GREY, 0.30);
blades = patch(ax, 'Vertices', bladeVerts(0), 'Faces', reshape(1:16, 4, 4)', ...
    'FaceColor', [0.25 0.30 0.38], 'EdgeColor', 'none');
tube3(ax, [9.8 ductY ductZ], [10.25 ductY ductZ], 0.16, ductColor, ductAlpha);
tube3(ax, [10.25 ductY ductZ-0.16], [10.25 ductY 5.3], 0.16, ductColor, ductAlpha);
plot3(ax, [7.0 7.0 7.0 7.0 7.0], [0 0 Ly Ly 0], [0 Lz Lz 0 0], ':', 'Color', [0.6 0.6 0.6]);   % roof line hint

% Supply air inlet on the left wall.
tube3(ax, [-1.5 1.5 2.5], [0 1.5 2.5], 0.16, [0.62 0.80 0.92], 0.30);
box3(ax, [-0.03 0.02], [1.2 1.8], [2.2 2.8], [0.45 0.65 0.85], 1, 'none');

% Door.
doorW = 0.9; doorH = 2.1; hingeX = 5.4;
door = patch(ax, [4.5 5.4 5.4 4.5], [0 0 0 0], [0 0 doorH doorH], [0.55 0.42 0.30], 'EdgeColor', [0.25 0.2 0.15]);

% People (up to 4 shown).
spots = [1.4 1.4; 2.1 2.6; 4.4 2.2; 5.0 3.2];
people = cell(1, 4);
for q = 1:4
    people{q} = person3(ax, spots(q, 1), spots(q, 2));
end

% Labels.
lbl = {'FontSize', 9, 'Color', [0.15 0.15 0.2], 'HorizontalAlignment', 'center', 'FontWeight', 'bold'};
text(ax, 3.2, 3.0, 0.95, 'Crusher', lbl{:});
text(ax, 3.1, 3.3, 2.05, 'Hood', lbl{:});
text(ax, genX, ductY, 3.95, 'General exhaust', lbl{:});
text(ax, 7.3, 3.9, 4.35, 'Pre-filter', lbl{:});
text(ax, 8.0, 3.9, 4.6, 'Carbon', lbl{:});
text(ax, 8.7, 3.9, 4.35, 'HEPA', lbl{:});
text(ax, 9.5, 3.9, 4.35, 'Fan + VFD', lbl{:});
text(ax, 10.25, 3.9, 5.55, 'Exhaust', lbl{:});
text(ax, -1.2, 1.5, 2.95, 'Supply air', lbl{:});
text(ax, 4.95, -0.35, 2.3, 'Door', lbl{:});
text(ax, 0.3, 0.3, 3.0, 'Laboratory 100 m^3', 'FontSize', 10, 'Color', [0.2 0.25 0.35], 'FontWeight', 'bold');

% ---- Particles ---------------------------------------------------------------
pathHood = [hoodX ductY 1.75; hoodX ductY ductZ; 7.0 ductY ductZ; 9.8 ductY ductZ; 10.25 ductY ductZ; 10.25 ductY 5.4];
pathGen  = [genX ductY Lz-0.05; genX ductY ductZ; 7.0 ductY ductZ; 9.8 ductY ductZ; 10.25 ductY ductZ; 10.25 ductY 5.4];
pathSup  = [-1.6 1.5 2.5; 0.1 1.5 2.5; 1.6 1.7 1.9];
pathCap  = [hoodX ductY 1.42; hoodX ductY 1.75; hoodX ductY ductZ; 7.0 ductY ductZ];
[cumHood, lenHood] = pathLength(pathHood);
[cumGen,  lenGen]  = pathLength(pathGen);
[cumSup,  lenSup]  = pathLength(pathSup);
[cumCap,  lenCap]  = pathLength(pathCap);
nAir = 70; nSup = 40; nCap = 45; nDust = 900;
sHood = rand(1, nAir) * lenHood;
sGen  = rand(1, nAir) * lenGen;
sSup  = rand(1, nSup) * lenSup;
sCap  = rand(1, nCap) * lenCap;
dustXYZ = [0.1 + rand(nDust, 1) * (Lx - 0.2), 0.1 + rand(nDust, 1) * (Ly - 0.2), 0.05 + rand(nDust, 1) * (Lz - 0.15)];

airC = [0.25 0.55 0.95];
pHood = plot3(ax, NaN, NaN, NaN, '.', 'MarkerSize', 13, 'Color', airC);
pGen  = plot3(ax, NaN, NaN, NaN, '.', 'MarkerSize', 13, 'Color', airC);
pSup  = plot3(ax, NaN, NaN, NaN, '.', 'MarkerSize', 13, 'Color', [0.45 0.80 0.95]);
pCap  = plot3(ax, NaN, NaN, NaN, '.', 'MarkerSize', 15, 'Color', DUSTC);
pDust = plot3(ax, NaN, NaN, NaN, '.', 'MarkerSize', 11, 'Color', DUSTC);

% ---- Lighting ----------------------------------------------------------------
light(ax, 'Position', [4 -6 10], 'Style', 'infinite');
light(ax, 'Position', [-6 8 6], 'Style', 'infinite', 'Color', [0.55 0.55 0.6]);
lighting(ax, 'gouraud');
try
    material(ax, 'dull');
catch
    % older releases: default material
end

% ---- Heads-up display --------------------------------------------------------
hudMode = annotation(fig, 'textbox', [0.01 0.90 0.18 0.08], 'String', 'INIT', 'FontSize', 20, ...
    'FontWeight', 'bold', 'Color', 'w', 'BackgroundColor', BLUE, 'EdgeColor', 'none', ...
    'HorizontalAlignment', 'center', 'VerticalAlignment', 'middle', 'FitBoxToText', 'off');
hudNote = annotation(fig, 'textbox', [0.20 0.92 0.79 0.06], 'String', '', 'FontSize', 13, ...
    'FontWeight', 'bold', 'EdgeColor', 'none', 'BackgroundColor', 'none', 'FitBoxToText', 'off', ...
    'VerticalAlignment', 'middle');
hudVals = annotation(fig, 'textbox', [0.01 0.30 0.18 0.59], 'String', '', 'FontSize', 11, ...
    'FontName', 'FixedWidth', 'EdgeColor', [0.8 0.8 0.8], 'BackgroundColor', [1 1 1], ...
    'FitBoxToText', 'off', 'VerticalAlignment', 'top', 'Margin', 8);
hudAlarms = annotation(fig, 'textbox', [0.01 0.08 0.18 0.21], 'String', '', 'FontSize', 9, ...
    'FontName', 'FixedWidth', 'EdgeColor', [0.8 0.8 0.8], 'BackgroundColor', [1 1 1], ...
    'FitBoxToText', 'off', 'VerticalAlignment', 'top', 'Margin', 6);
annotation(fig, 'textbox', [0.01 0.005 0.98 0.065], 'String', { ...
    ['Keys (click the figure first):  space pause | + / - speed | O orbit | C crusher | X dusty sample | ' ...
    'P / L person in / out | D door | F fan failure | E emergency | A acknowledge | R reset | S restart show.   ' ...
    'Mouse: drag to rotate, scroll to zoom.'], ...
    ['Educational simulation - not connected to equipment - not a safety controller. All values simulated. ' ...
    'Dust particles: their number follows the modelled (well-mixed) room concentration; positions are illustrative.']}, ...
    'FontSize', 9, 'EdgeColor', 'none', 'Color', [0.3 0.3 0.35], 'FitBoxToText', 'off');

% ---- Main loop -----------------------------------------------------------------
tFrame = tic;
while alive && isvalid(fig)
    dtR = min(toc(tFrame), 0.1);
    tFrame = tic;

    % Advance the simulation.
    if running
        acc = acc + dtR * speed;
        n = min(floor(acc / cfg.dtS), 80);
        acc = acc - n * cfg.dtS;
        for k = 1:n
            actions = pending;
            pending = cell(0, 2);
            if scripted
                while cursor <= size(show, 1) && show{cursor, 1} <= S.t
                    if ~isempty(show{cursor, 2})
                        actions(end + 1, :) = show(cursor, 2:3); %#ok<AGROW>
                    end
                    note = show{cursor, 4};
                    cursor = cursor + 1;
                end
            end
            S = E.step(S, cfg, actions);
        end
    end

    animate(dtR);
    drawnow limitrate;
    if orbit
        [az, el] = view(ax);
        view(ax, az + 5 * dtR, el);
    end
    pause(0.005);
end

% =========================================================================
% Nested functions
% =========================================================================

    function animate(dtR)
        if ~isvalid(fig)
            return
        end
        L = S.last;
        C = S.C;

        % Fan blades spin with the fan speed.
        fanAngle = mod(fanAngle + S.pl.fanSpeed * 14 * dtR * running, 2 * pi);
        blades.Vertices = bladeVerts(fanAngle);
        if S.U.fanFault || S.A.active(K.A_FAN_FAIL)
            fanHousing.FaceColor = RED;
        elseif S.pl.fanSpeed > 0.02
            fanHousing.FaceColor = GREEN;
        else
            fanHousing.FaceColor = GREY;
        end

        % Air in the ducts: speed follows each branch's airflow.
        vScale = 2.2 / 2064 * running;
        sGen = mod(sGen + L.qGeneral * vScale * dtR, lenGen);
        xyz = alongPath(pathGen, cumGen, sGen);
        set(pGen, 'XData', xyz(:, 1), 'YData', xyz(:, 2), 'ZData', xyz(:, 3));
        if L.qLev > 20
            sHood = mod(sHood + L.qLev * vScale * dtR, lenHood);
            xyz = alongPath(pathHood, cumHood, sHood);
            set(pHood, 'XData', xyz(:, 1), 'YData', xyz(:, 2), 'ZData', xyz(:, 3));
        else
            set(pHood, 'XData', NaN, 'YData', NaN, 'ZData', NaN);
        end
        sSup = mod(sSup + S.pl.qSupply * vScale * dtR, lenSup);
        xyz = alongPath(pathSup, cumSup, sSup);
        set(pSup, 'XData', xyz(:, 1), 'YData', xyz(:, 2), 'ZData', xyz(:, 3));

        % Dust captured at the hood (crusher running): share = capture efficiency.
        nC = 0;
        if C.crusherRunning
            nC = round(nCap * L.captureEff * min(1, S.U.dustGenMultiplier));
        end
        if nC > 0
            sCap = mod(sCap + max(L.qLev, 200) * vScale * dtR, lenCap);
            xyz = alongPath(pathCap, cumCap, sCap(1:nC));
            xyz(:, 1:2) = xyz(:, 1:2) + 0.05 * randn(nC, 2);
            set(pCap, 'XData', xyz(:, 1), 'YData', xyz(:, 2), 'ZData', xyz(:, 3));
        else
            set(pCap, 'XData', NaN, 'YData', NaN, 'ZData', NaN);
        end

        % Dust in the room: number of particles follows the modelled concentration.
        nD = min(nDust, round(nDust * S.pl.dust / cfg.dustCrit));
        if running
            dustXYZ = dustXYZ + 0.03 * randn(nDust, 3);
            dustXYZ(:, 1) = min(max(dustXYZ(:, 1), 0.05), Lx - 0.05);
            dustXYZ(:, 2) = min(max(dustXYZ(:, 2), 0.05), Ly - 0.05);
            dustXYZ(:, 3) = min(max(dustXYZ(:, 3), 0.05), Lz - 0.05);
        end
        if nD > 0
            set(pDust, 'XData', dustXYZ(1:nD, 1), 'YData', dustXYZ(1:nD, 2), 'ZData', dustXYZ(1:nD, 3));
        else
            set(pDust, 'XData', NaN, 'YData', NaN, 'ZData', NaN);
        end

        % Crusher: orange and shaking while it runs.
        if C.crusherRunning
            crusher.FaceColor = [0.92 0.50 0.12];
            crusher.Vertices = crusherV0 + 0.012 * randn(1, 3) * running;
        elseif S.U.crusherRequest
            crusher.FaceColor = AMBER;
            crusher.Vertices = crusherV0;
        else
            crusher.FaceColor = GREY;
            crusher.Vertices = crusherV0;
        end

        % Hood colour from the face velocity sensor; damper from its position.
        hv = sv(K.S_HOODVEL);
        if S.pl.levDamper < 0.05
            hood.FaceColor = GREY;
        elseif isnan(hv)
            hood.FaceColor = [0.5 0.5 0.5];
        elseif hv >= 0.9 * cfg.hoodVelocityTarget
            hood.FaceColor = GREEN;
        else
            hood.FaceColor = RED;
        end
        damper.FaceColor = (1 - S.pl.levDamper) * GREY + S.pl.levDamper * GREEN;

        % Filters by loading (controller estimate; carbon by modelled saturation).
        preBox.FaceColor  = loadColor(C.filterEstPre);
        carBox.FaceColor  = loadColor(S.pl.carbonSat);
        hepaBox.FaceColor = loadColor(C.filterEstHepa);

        % Door swings open / closed.
        target = 75 * pi / 180 * S.U.doorOpen;
        doorAngle = doorAngle + max(-2 * dtR, min(2 * dtR, target - doorAngle));
        dx = hingeX - doorW * cos(doorAngle);
        dy = doorW * sin(doorAngle);
        set(door, 'XData', [dx hingeX hingeX dx], 'YData', [dy 0 0 dy]);
        if S.U.doorOpen
            door.FaceColor = RED;
        else
            door.FaceColor = [0.55 0.42 0.30];
        end

        % People.
        for p = 1:4
            vis = 'off';
            if p <= S.U.occupants
                vis = 'on';
            end
            set(people{p}, 'Visible', vis);
        end

        % Floor ring and heads-up display.
        ring.Color = modeColor(C.mode, :);
        hudMode.String = strrep(K.modeNames{C.mode}, '_', ' ');
        hudMode.BackgroundColor = modeColor(C.mode, :);
        if running
            state = sprintf('%gx', speed);
        else
            state = 'PAUSED';
        end
        hudNote.String = sprintf('[%02d:%02d  %s]  %s', floor(S.t / 60), floor(mod(S.t, 60)), state, note);

        [qGen, qLev] = measuredFlows();
        dp = sv(K.S_ROOMDP);
        pct = P.savingsPercent(S.baselineKwh, S.smartKwh);
        if C.crusherRunning
            cr = 'RUNNING';
        elseif C.startLockout
            cr = 'BLOCKED';
        elseif S.U.crusherRequest
            cr = 'PROVING';
        else
            cr = 'off';
        end
        hudVals.String = {
            'SENSOR READINGS'
            ''
            sprintf('General air %s', num(qGen, '%5.0f', 'm3/h'))
            sprintf('Air changes %s', num(qGen / cfg.roomVolumeM3, '%5.1f', '/h'))
            sprintf('Hood air    %s', num(qLev, '%5.0f', 'm3/h'))
            sprintf('Hood vel.   %s', num(hv, '%5.2f', 'm/s'))
            sprintf('Room dP     %s', num(dp, '%5.1f', 'Pa'))
            sprintf('Dust        %s', num(sv(K.S_DUST), '%5.2f', 'mg/m3'))
            sprintf('Temperature %s', num(sv(K.S_TEMP), '%5.1f', 'degC'))
            sprintf('Fan speed   %s', num(100 * sv(K.S_FANSPEED), '%5.0f', '%'))
            ''
            'MODEL'
            sprintf('Fan power   %5.2f kW', L.powerKw)
            sprintf('Baseline    %5.2f kW', S.baselinePowerKw)
            sprintf('Energy      %6.3f kWh', S.smartKwh)
            sprintf('Constant    %6.3f kWh', S.baselineKwh)
            sprintf('Difference  %s', num(pct, '%5.1f', '%'))
            ''
            sprintf('People      %d', S.U.occupants)
            sprintf('Crusher     %s', cr)
            sprintf('Door        %s', onOff(S.U.doorOpen, 'OPEN', 'closed'))
            };

        active = find(S.A.active);
        if isempty(active)
            hudAlarms.String = {'ALARMS', '', 'none active'};
            hudAlarms.Color = [0.2 0.2 0.2];
        else
            lines = {'ALARMS', ''};
            for a = 1:min(numel(active), 9)
                j = active(a);
                tag = onOff(K.critical(j), 'CRIT', 'WARN');
                ack = onOff(S.A.acked(j), 'ack', 'NEW');
                lines{end + 1} = sprintf('%s %-3s %s', tag, ack, K.alarmNames{j}); %#ok<AGROW>
            end
            hudAlarms.String = lines;
            hudAlarms.Color = onOff(any(K.critical(active)), RED, [0.6 0.4 0]);
        end
    end

    function v = sv(i)
        % Sensor value if trustworthy, otherwise NaN.
        if S.sens.quality(i) == 0 && isfinite(S.sens.value(i))
            v = S.sens.value(i);
        else
            v = NaN;
        end
    end

    function [qGen, qLev] = measuredFlows()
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

    function takeControl()
        if scripted
            scripted = false;
            note = 'Free play: you are in control';
        end
    end

    function onKey(~, evt)
        key = lower(evt.Character);
        if isempty(key)
            return
        end
        switch key
            case ' '
                running = ~running;
            case {'+', '='}
                speed = min(60, speed * 2);
            case {'-', '_'}
                speed = max(0.5, speed / 2);
            case 'o'
                orbit = ~orbit;
            case 'c'
                takeControl();
                pending(end + 1, :) = {'crusherRequest', ~S.U.crusherRequest};
            case 'x'
                takeControl();
                pending(end + 1, :) = {'dustGenMultiplier', onOff(S.U.dustGenMultiplier > 1, 1, 8)};
            case 'p'
                takeControl();
                pending(end + 1, :) = {'occupants', min(4, S.U.occupants + 1)};
            case 'l'
                takeControl();
                pending(end + 1, :) = {'occupants', max(0, S.U.occupants - 1)};
            case 'd'
                takeControl();
                pending(end + 1, :) = {'doorOpen', ~S.U.doorOpen};
            case 'f'
                takeControl();
                pending(end + 1, :) = {'fanFault', ~S.U.fanFault};
            case 'e'
                takeControl();
                pending(end + 1, :) = {'emergency', ~S.U.emergency};
            case 'a'
                pending(end + 1, :) = {'ackAll', []};
            case 'r'
                pending(end + 1, :) = {'reset', []};
            case 's'
                S = E.init(cfg, true);
                cursor = 1;
                pending = cell(0, 2);
                scripted = true;
                acc = 0;
                note = show{1, 4};
        end
    end

    function onClose(~, ~)
        alive = false;
        delete(fig);
    end
end

% =========================================================================
% Geometry helpers
% =========================================================================

function h = box3(ax, x, y, z, color, alpha, edge)
V = [x(1) y(1) z(1); x(2) y(1) z(1); x(2) y(2) z(1); x(1) y(2) z(1);
     x(1) y(1) z(2); x(2) y(1) z(2); x(2) y(2) z(2); x(1) y(2) z(2)];
F = [1 2 3 4; 5 6 7 8; 1 2 6 5; 2 3 7 6; 3 4 8 7; 4 1 5 8];
h = patch(ax, 'Vertices', V, 'Faces', F, 'FaceColor', color, 'FaceAlpha', alpha, 'EdgeColor', edge);
end

function h = tube3(ax, p0, p1, r, color, alpha)
% Cylinder of radius r from point p0 to point p1.
[X, Y, Z] = cylinder(r, 28);
d = p1 - p0;
len = norm(d);
u = d / len;
if abs(u(3)) < 0.9
    a = [0 0 1];
else
    a = [1 0 0];
end
e1 = cross(u, a); e1 = e1 / norm(e1);
e2 = cross(u, e1);
Xw = p0(1) + X * e1(1) + Y * e2(1) + Z * len * u(1);
Yw = p0(2) + X * e1(2) + Y * e2(2) + Z * len * u(2);
Zw = p0(3) + X * e1(3) + Y * e2(3) + Z * len * u(3);
h = surf(ax, Xw, Yw, Zw, 'FaceColor', color, 'EdgeColor', 'none', 'FaceAlpha', alpha);
end

function hs = person3(ax, x, y)
body = tube3(ax, [x y 0], [x y 1.35], 0.17, [0.20 0.40 0.70], 1);
[sx, sy, sz] = sphere(16);
head = surf(ax, x + 0.13 * sx, y + 0.13 * sy, 1.55 + 0.13 * sz, 'FaceColor', [0.95 0.78 0.62], 'EdgeColor', 'none');
hs = [body, head];
end

function V = bladeVerts(theta)
% Four fan blades in the plane x = 9.5, centred on the duct axis.
cx = 9.5; cy = 3.9; cz = 3.6;
r1 = 0.08; r2 = 0.42; w = 0.32;
V = zeros(16, 3);
for k = 1:4
    a = theta + (k - 1) * pi / 2;
    ang = [a - w, a + w, a + 0.6 * w, a - 0.6 * w];
    rad = [r1, r1, r2, r2];
    rows = (k - 1) * 4 + (1:4);
    V(rows, 1) = cx + [-0.03 0.03 0.03 -0.03];
    V(rows, 2) = cy + rad .* cos(ang);
    V(rows, 3) = cz + rad .* sin(ang);
end
end

function [cum, total] = pathLength(pts)
seg = sqrt(sum(diff(pts, 1, 1) .^ 2, 2));
cum = [0; cumsum(seg)];
total = cum(end);
end

function xyz = alongPath(pts, cum, s)
s = s(:);
xyz = [interp1(cum, pts(:, 1), s), interp1(cum, pts(:, 2), s), interp1(cum, pts(:, 3), s)];
end

function s = num(v, fmt, unit)
if isnan(v)
    s = '  ---';
else
    s = [sprintf(fmt, v), ' ', unit];
end
end

function out = onOff(cond, a, b)
if cond
    out = a;
else
    out = b;
end
end
