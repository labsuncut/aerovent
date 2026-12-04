function cfg = aerovent_config()
%AEROVENT_CONFIG Default engineering configuration of the AEROVENT simulator.
%
%   cfg = aerovent_config() returns a struct with every model parameter.
%   Same values as src/configuration/defaults.ts in the web application.
%
%   Provenance of each value:
%     [source]   stated in the source design document
%     [proposed] proposed by the source, not validated there
%     [assumed]  demonstration assumption of this simulator. NOT a design value.
%
%   Educational simulator only. Not connected to equipment. Not a safety controller.

% --- Ventilation ---------------------------------------------------------
cfg.roomVolumeM3       = 100;    % m3      [source]  laboratory volume
cfg.achTarget          = 12;     % 1/h     [source]  general ventilation target
cfg.achStandby         = 6;      % 1/h     [assumed] standby setpoint
cfg.achBoost           = 16;     % 1/h     [assumed] elevated-demand setpoint
cfg.achFloor           = 4;      % 1/h     [assumed] modeled minimum ventilation floor

% --- Hood ----------------------------------------------------------------
cfg.hoodWidthM         = 0.8;    % m       [source]  hood opening width (0.6-1.0 m)
cfg.hoodDepthM         = 0.15;   % m       [assumed] hood opening depth
cfg.hoodVelocityTarget = 2.0;    % m/s     [source]  face velocity at the hood opening

% --- Room pressure -------------------------------------------------------
cfg.pressureMinPa      = -12;    % Pa      [source]  lower limit
cfg.pressureMaxPa      = -5;     % Pa      [source]  upper limit
cfg.supplyOffsetM3h    = 200;    % m3/h    [assumed] exhaust minus supply
cfg.leakCoeff          = 51;     % m3/h/Pa^n [assumed] envelope leakage coefficient
cfg.leakExp            = 0.65;   % -       [assumed] leakage flow exponent

% --- Fan -----------------------------------------------------------------
cfg.fanRatedFlowM3h    = 2800;   % m3/h    [assumed] flow at 100 % speed, clean filters
cfg.fanRatedPowerKw    = 2.2;    % kW      [assumed] shaft power at 100 % speed
cfg.fanShutoffPa       = 1200;   % Pa      [assumed] shut-off pressure at 100 %
cfg.fanDesignPa        = 800;    % Pa      [assumed] system pressure at rated flow, clean
cfg.vfdRampPctPerS     = 5;      % %/s     [assumed] VFD ramp rate
cfg.baselineSpeedPct   = 75;     % %       [assumed] constant-speed baseline fan speed

% --- Contaminants --------------------------------------------------------
cfg.dustGenMgPerMin    = 600;    % mg/min  [assumed] crusher dust generation
cfg.captureEffMax      = 0.95;   % -       [assumed] maximum hood capture efficiency
cfg.dustWarn           = 3;      % mg/m3   [assumed] demo warning threshold (NOT an exposure limit)
cfg.dustCrit           = 10;     % mg/m3   [assumed] demo critical threshold (NOT an exposure limit)
cfg.depositionPerH     = 0.5;    % 1/h     [assumed] dust deposition rate
cfg.vocGenPerMin       = 2000;   % idx.m3/min [assumed] illustrative VOC generation
cfg.vocWarn            = 25;     % idx     [assumed] VOC index demo warning

% --- Thermal -------------------------------------------------------------
cfg.tempSupplyC        = 22;     % degC    [assumed]
cfg.tempAmbientC       = 24;     % degC    [assumed]
cfg.tempWarn           = 28;     % degC    [assumed] demo warning
cfg.tempCrit           = 35;     % degC    [assumed] demo critical
cfg.crusherHeatKw      = 1.5;    % kW      [assumed]
cfg.occupantHeatKw     = 0.1;    % kW      [assumed]
cfg.thermalMassMult    = 2;      % x       [assumed]
cfg.envelopeUaKwPerK   = 0.05;   % kW/K    [assumed]

% --- Filters -------------------------------------------------------------
cfg.filterMaintPct     = 85;     % %       [proposed] maintenance notification
cfg.prefilterCapG      = 2000;   % g       [assumed]
cfg.hepaCapG           = 3000;   % g       [assumed]
cfg.carbonCapUnits     = 5e7;    % idx.m3  [assumed]

% --- Control timing ------------------------------------------------------
cfg.occupancyOffDelayS  = 60;    % s       [assumed]
cfg.proveTimeS          = 5;     % s       [assumed]
cfg.prestartTimeoutS    = 45;    % s       [assumed]
cfg.purgeDurationS      = 120;   % s       [assumed]
cfg.lossDelayS          = 3;     % s       [assumed]
cfg.recoveryTimeS       = 10;    % s       [assumed]
cfg.pressureAlarmDelayS = 15;    % s       [assumed]
cfg.staleTimeoutS       = 10;    % s       [assumed]

% --- Economics (placeholders) -------------------------------------------
cfg.tariffJodPerKwh         = 0.12;  % JOD/kWh  [assumed]
cfg.emissionFactorKgPerKwh  = 0;     % kgCO2/kWh, 0 = not entered
cfg.annualOperatingHours    = 8760;  % h/yr     [assumed]
cfg.capexBaselineJod        = 4000;  % JOD      [assumed]
cfg.capexSmartJod           = 5500;  % JOD      [assumed]
cfg.maintBaselineJodPerYear = 400;   % JOD/yr   [assumed]
cfg.maintSmartJodPerYear    = 450;   % JOD/yr   [assumed]
cfg.lifecycleYears          = 10;    % yr       [assumed]

% --- Fixed model constants (all assumed) ---------------------------------
cfg.dtS           = 0.5;        % s, fixed simulation timestep
cfg.seed          = 20261204;   % seed of the sensor-noise generator
% Share of clean-system pressure loss at rated flow for each element.
cfg.shareDuct      = 0.44;
cfg.sharePrefilter = 0.10;
cfg.shareCarbon    = 0.15;
cfg.shareHepa      = 0.31;
% Filter resistance multiplier at 100 % loading = 1 + K.
cfg.filterLoadingK = 3;
% Fraction of collected dust mass retained by each stage.
cfg.splitPrefilter = 0.70;
cfg.splitCarbon    = 0.02;
cfg.splitHepa      = 0.28;
end
