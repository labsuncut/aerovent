import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { deriveMeasurements } from '../../engineering/measurements';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion';
import { useT } from '../../localization/i18n';
import { STATUS_NAMES } from '../../localization/strings';
import { actions, getState, useApp } from '../../state/store';
import type { EquipmentId, Status } from '../../types';
import { fmt } from '../../utilities/format';
import { EQUIPMENT, equipmentLive } from './equipment';

// --- Isometric projection (metres → SVG units). Conceptual layout, not to scale. ----------------
const S = 36;
const OX = 190;
const OY = 118;
const VB_W = 680;
const VB_H = 430;
type V3 = readonly [number, number, number];
const px = (x: number, y: number): number => OX + (x - y) * 0.866 * S;
const py = (x: number, y: number, z: number): number => OY + (x + y) * 0.5 * S - z * S;
const pt = (x: number, y: number, z: number): string => `${px(x, y).toFixed(1)},${py(x, y, z).toFixed(1)}`;
const poly = (...points: V3[]): string => points.map((p) => pt(p[0], p[1], p[2])).join(' ');

/** Assumed room proportions for drawing: 8 × 5 × 2.5 m = 100 m³. */
const ROOM = { x: 8, y: 5, z: 2.5 };

function Box({ a, b, className = '' }: { a: V3; b: V3; className?: string }) {
  const [x0, y0, z0] = a;
  const [x1, y1, z1] = b;
  return (
    <g className={`box ${className}`}>
      <polygon className="face-top" points={poly([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1])} />
      <polygon className="face-left" points={poly([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1])} />
      <polygon className="face-right" points={poly([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1])} />
    </g>
  );
}

type Layer = 'structure' | 'ducts' | 'airflow' | 'sensors' | 'labels';
const LAYERS: Layer[] = ['structure', 'ducts', 'airflow', 'sensors', 'labels'];

/** Anchor point of each equipment item (for labels and status markers). */
const ANCHOR: Record<EquipmentId, V3> = {
  room: [0.6, 4.6, 0],
  crusher: [3.2, 3.25, 0.6],
  hood: [3.2, 3.3, 1.7],
  supply: [6, 4.2, 2.5],
  generalExhaust: [5.6, 1.15, 2.15],
  duct: [7.2, 1.15, 2.45],
  prefilter: [9.25, 1.45, 2.75],
  carbon: [10.2, 1.45, 2.75],
  hepa: [11.2, 1.45, 2.75],
  fan: [12.4, 1.4, 2.7],
  vfd: [7.6, 0, 1.75],
  panel: [6.6, 0, 1.75],
  sensMotion: [0, 0.5, 2.3],
  sensDust: [4.3, 0, 1.6],
  sensTemp: [5.2, 0, 1.6],
  sensRoomDp: [0, 3.0, 1.5],
  sensFlow: [7.9, 1.0, 2.45],
  sensFilterDp: [10.2, 0.55, 2.95],
  stack: [13.15, 1.0, 4.4],
};

/** In-scene labels: absolute SVG position, anchor, and a short bilingual name. */
const LABELS: { id: EquipmentId; x: number; y: number; anchor: 'start' | 'middle' | 'end'; text: readonly [string, string] }[] = [
  { id: 'hood', x: 152, y: 150, anchor: 'end', text: ['Capture hood (LEV)', 'هود الالتقاط'] },
  { id: 'crusher', x: 156, y: 226, anchor: 'end', text: ['Oil shale crusher', 'كسارة الصخر الزيتي'] },
  { id: 'supply', x: 104, y: 176, anchor: 'end', text: ['Fresh-air supply', 'تزويد الهواء النقي'] },
  { id: 'generalExhaust', x: 216, y: 110, anchor: 'start', text: ['General exhaust', 'السحب العام'] },
  { id: 'panel', x: 392, y: 226, anchor: 'middle', text: ['Control panel', 'لوحة التحكم'] },
  { id: 'vfd', x: 436, y: 212, anchor: 'start', text: ['VFD', 'مغير التردد'] },
  { id: 'prefilter', x: 449, y: 192, anchor: 'middle', text: ['Pre-filter', 'فلتر أولي'] },
  { id: 'carbon', x: 482, y: 208, anchor: 'middle', text: ['Carbon', 'كربون نشط'] },
  { id: 'hepa', x: 514, y: 225, anchor: 'middle', text: ['HEPA', 'HEPA'] },
  { id: 'fan', x: 533, y: 316, anchor: 'middle', text: ['Exhaust fan', 'مروحة السحب'] },
  { id: 'stack', x: 584, y: 216, anchor: 'start', text: ['Discharge', 'الطرد'] },
];

interface EqProps {
  id: EquipmentId;
  selected: EquipmentId | null;
  status: Status;
  label: string;
  children: ReactNode;
}

function Eq({ id, selected, status, label, children }: EqProps) {
  const onKey = (e: KeyboardEvent<SVGGElement>): void => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      actions.select(id);
    }
  };
  return (
    <g
      className={`eq eq-${status} ${selected === id ? 'eq-selected' : ''}`}
      data-eq={id}
      data-testid={`eq-${id}`}
      role="button"
      tabIndex={0}
      aria-label={label}
      aria-pressed={selected === id}
      onClick={(e) => {
        e.stopPropagation();
        actions.select(id);
      }}
      onKeyDown={onKey}
    >
      {children}
    </g>
  );
}

function SensorDot({ at }: { at: V3 }) {
  const cx = px(at[0], at[1]);
  const cy = py(at[0], at[1], at[2]);
  return (
    <>
      <circle cx={cx} cy={cy} r={11} className="hit" />
      <rect x={cx - 5} y={cy - 5} width={10} height={10} rx={2} className="sensor-body" />
      <circle cx={cx} cy={cy} r={1.8} className="sensor-eye" />
    </>
  );
}

interface SceneProps {
  layers: Record<Layer, boolean>;
  selected: EquipmentId | null;
  /** EquipmentId → Status, serialised so the static scene only re-renders when a status changes. */
  statusKey: string;
  lang: 'en' | 'ar';
  occupants: number;
  crusherRunning: boolean;
}

/** Geometry that does not change every tick. */
const Scene = memo(function Scene({ layers, selected, statusKey, lang, occupants, crusherRunning }: SceneProps) {
  const statuses = useMemo(() => JSON.parse(statusKey) as Record<EquipmentId, Status>, [statusKey]);
  const name = (id: EquipmentId): string => EQUIPMENT[id].name[lang];
  const eq = (id: EquipmentId, children: ReactNode): ReactNode => (
    <Eq id={id} selected={selected} status={statuses[id]} label={name(id)}>
      {children}
    </Eq>
  );
  const gridLines: ReactNode[] = [];
  for (let x = 1; x < ROOM.x; x += 1) gridLines.push(<line key={`gx${x}`} x1={px(x, 0)} y1={py(x, 0, 0)} x2={px(x, ROOM.y)} y2={py(x, ROOM.y, 0)} />);
  for (let y = 1; y < ROOM.y; y += 1) gridLines.push(<line key={`gy${y}`} x1={px(0, y)} y1={py(0, y, 0)} x2={px(ROOM.x, y)} y2={py(ROOM.x, y, 0)} />);

  return (
    <>
      {layers.structure && (
        <>
          {eq(
            'room',
            <>
              <polygon className="wall wall-a" points={poly([0, 0, 0], [ROOM.x, 0, 0], [ROOM.x, 0, ROOM.z], [0, 0, ROOM.z])} />
              <polygon className="wall wall-b" points={poly([0, 0, 0], [0, ROOM.y, 0], [0, ROOM.y, ROOM.z], [0, 0, ROOM.z])} />
              <polygon className="floor" points={poly([0, 0, 0], [ROOM.x, 0, 0], [ROOM.x, ROOM.y, 0], [0, ROOM.y, 0])} />
              <g className="floor-grid">{gridLines}</g>
              {/* door on the left wall */}
              <polygon className="door" points={poly([0, 3.5, 0], [0, 4.4, 0], [0, 4.4, 2.05], [0, 3.5, 2.05])} />
              <polyline className="cut-line" points={poly([ROOM.x, 0, 0], [ROOM.x, ROOM.y, 0], [0, ROOM.y, 0])} />
            </>,
          )}
          {/* plant area outside the room */}
          <polygon className="pad" points={poly([8.5, 0.2, 0], [13.7, 0.2, 0], [13.7, 1.8, 0], [8.5, 1.8, 0])} />
          <g className="legs">
            {[8.95, 11.6, 12.05, 12.75].map((x) => (
              <line key={x} x1={px(x, 1.45)} y1={py(x, 1.45, 1.85)} x2={px(x, 1.45)} y2={py(x, 1.45, 0)} />
            ))}
          </g>
        </>
      )}

      {layers.structure &&
        eq(
          'panel',
          <>
            <polygon className="equip-face" points={poly([6.2, 0, 0.75], [7.0, 0, 0.75], [7.0, 0, 1.75], [6.2, 0, 1.75])} />
            <polygon className="screen" points={poly([6.3, 0, 1.2], [6.9, 0, 1.2], [6.9, 0, 1.65], [6.3, 0, 1.65])} />
          </>,
        )}
      {layers.structure &&
        eq(
          'vfd',
          <>
            <polygon className="equip-face" points={poly([7.2, 0, 0.95], [7.7, 0, 0.95], [7.7, 0, 1.75], [7.2, 0, 1.75])} />
            <polyline className="vfd-wave" points={poly([7.27, 0, 1.4], [7.36, 0, 1.55], [7.45, 0, 1.4], [7.54, 0, 1.55], [7.63, 0, 1.4])} />
          </>,
        )}

      {layers.ducts && (
        <>
          {eq(
            'duct',
            <>
              <Box a={[0.9, 0.85, 2.15]} b={[8.95, 1.15, 2.45]} className="duct" />
              <Box a={[11.6, 0.85, 2.15]} b={[12.05, 1.15, 2.45]} className="duct" />
              <Box a={[12.75, 0.85, 2.15]} b={[13.0, 1.15, 2.45]} className="duct" />
            </>,
          )}
          {eq(
            'generalExhaust',
            <>
              {[1.5, 5.6].map((x) => (
                <g key={x}>
                  <polygon className="grille" points={poly([x - 0.3, 0.8, 2.13], [x + 0.3, 0.8, 2.13], [x + 0.3, 1.2, 2.13], [x - 0.3, 1.2, 2.13])} />
                  <line className="grille-slat" x1={px(x - 0.3, 1.0)} y1={py(x - 0.3, 1.0, 2.13)} x2={px(x + 0.3, 1.0)} y2={py(x + 0.3, 1.0, 2.13)} />
                </g>
              ))}
            </>,
          )}
        </>
      )}

      {layers.structure &&
        eq(
          'crusher',
          <>
            <Box a={[2.4, 2.55, 0]} b={[3.2, 3.25, 0.95]} className={`machine ${crusherRunning ? 'machine-on' : ''}`} />
            <Box a={[2.6, 2.72, 0.95]} b={[3.0, 3.08, 1.12]} className="machine machine-hopper" />
          </>,
        )}

      {layers.ducts && (
        <>
          <g className="duct-plain">
            <Box a={[2.65, 1.15, 2.15]} b={[2.95, 2.75, 2.45]} className="duct" />
            <Box a={[2.65, 2.75, 1.8]} b={[2.95, 3.05, 2.45]} className="duct" />
          </g>
          {eq('hood', <Box a={[2.35, 2.5, 1.55]} b={[3.25, 3.3, 1.8]} className="hood" />)}
        </>
      )}

      {layers.structure && occupants > 0 && (
        <g className="person" aria-hidden="true">
          {Array.from({ length: Math.min(occupants, 4) }, (_, i) => {
            const x = 4.3 + i * 0.75;
            const y = 3.5 + (i % 2) * 0.5;
            return (
              <g key={i}>
                <line x1={px(x, y)} y1={py(x, y, 0)} x2={px(x, y)} y2={py(x, y, 1.45)} />
                <circle cx={px(x, y)} cy={py(x, y, 1.6)} r={3.6} />
              </g>
            );
          })}
        </g>
      )}

      {layers.ducts && (
        <>
          {eq(
            'supply',
            <>
              <Box a={[1.4, 4.05, 2.3]} b={[6.6, 4.35, 2.5]} className="duct duct-supply" />
              {[2, 6].map((x) => (
                <polygon key={x} className="grille grille-supply" points={poly([x - 0.3, 3.95, 2.28], [x + 0.3, 3.95, 2.28], [x + 0.3, 4.45, 2.28], [x - 0.3, 4.45, 2.28])} />
              ))}
            </>,
          )}
        </>
      )}

      {layers.structure && (
        <>
          {eq('prefilter', <Box a={[8.95, 0.55, 1.85]} b={[9.65, 1.45, 2.75]} className="filter filter-pre" />)}
          <Box a={[9.65, 0.85, 2.15]} b={[9.8, 1.15, 2.45]} className="duct" />
          {eq('carbon', <Box a={[9.8, 0.55, 1.85]} b={[10.6, 1.45, 2.75]} className="filter filter-carbon" />)}
          <Box a={[10.6, 0.85, 2.15]} b={[10.8, 1.15, 2.45]} className="duct" />
          {eq('hepa', <Box a={[10.8, 0.55, 1.85]} b={[11.6, 1.45, 2.75]} className="filter filter-hepa" />)}
          {eq(
            'fan',
            <>
              <Box a={[12.05, 0.6, 1.9]} b={[12.75, 1.4, 2.7]} className="fan-case" />
              <circle className="fan-ring" cx={px(12.4, 1.4)} cy={py(12.4, 1.4, 2.3)} r={9} />
              <circle className="fan-hub" cx={px(12.4, 1.4)} cy={py(12.4, 1.4, 2.3)} r={2.2} />
            </>,
          )}
          {eq('stack', <Box a={[13.0, 0.85, 2.15]} b={[13.3, 1.15, 4.4]} className="duct stack" />)}
        </>
      )}

      {layers.sensors && (
        <g className="sensors">
          {(['sensMotion', 'sensDust', 'sensTemp', 'sensRoomDp', 'sensFlow', 'sensFilterDp'] as const).map((id) => (
            <Eq key={id} id={id} selected={selected} status={statuses[id]} label={name(id)}>
              <SensorDot at={ANCHOR[id]} />
            </Eq>
          ))}
        </g>
      )}

      {layers.labels && (
        <g className="labels" aria-hidden="true">
          {LABELS.map((l) => (
            <text key={l.id} x={l.x} y={l.y} textAnchor={l.anchor} className={`label label-${statuses[l.id]}`}>
              {l.text[lang === 'ar' ? 1 : 0]}
            </text>
          ))}
        </g>
      )}
    </>
  );
});

// --- Particle animation ----------------------------------------------------------------------
interface Particle {
  alive: boolean;
  kind: 'air' | 'dust';
  path: V3[];
  seg: number;
  u: number;
  speed: number;
}
const POOL = 150;
const DUCT_OUT: V3[] = [
  [8.9, 1, 2.3],
  [11.7, 1, 2.3],
  [13.15, 1, 2.3],
  [13.15, 1, 4.9],
];
const HOOD_ROUTE: V3[] = [
  [2.8, 2.9, 1.6],
  [2.8, 2.9, 2.3],
  [2.8, 1, 2.3],
];

function dist(a: V3, b: V3): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
}

/**
 * Illustrative particles. Their numbers, speeds and routing are all taken from the simulation
 * state each frame (supply flow, total flow, hood share, crusher state, capture efficiency).
 * Only their small positional jitter is cosmetic. This is NOT a CFD result.
 */
function useParticles(groupRef: React.RefObject<SVGGElement | null>, enabled: boolean): void {
  useEffect(() => {
    const group = groupRef.current;
    if (!group || !enabled) return;
    const nodes = Array.from(group.querySelectorAll('circle'));
    const particles: Particle[] = nodes.map(() => ({ alive: false, kind: 'air', path: [], seg: 0, u: 0, speed: 1 }));
    let rngState = 987654321;
    const rnd = (): number => {
      rngState = (Math.imul(rngState, 1664525) + 1013904223) | 0;
      return (rngState >>> 0) / 4294967296;
    };
    let airDebt = 0;
    let dustDebt = 0;
    let frame = 0;
    let last = performance.now();

    const spawn = (kind: Particle['kind'], path: V3[], speed: number): void => {
      const p = particles.find((q) => !q.alive);
      if (!p) return;
      p.alive = true;
      p.kind = kind;
      p.path = path;
      p.seg = 0;
      p.u = 0;
      p.speed = speed;
    };

    const tick = (now: number): void => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const { sim, cfg, running } = getState();
      const plant = sim.plant;
      const flowRatio = plant.qTotalM3h / cfg.fanRatedFlowM3h;
      if (running) {
        const base = 0.5 + 2.2 * flowRatio;
        // Room air: supply grille → room → general grille or hood, in proportion to branch flows.
        airDebt += dt * (plant.qSupplyM3h / 1200) * 7;
        while (airDebt >= 1) {
          airDebt -= 1;
          const gx = rnd() < 0.5 ? 2 : 6;
          const start: V3 = [gx + (rnd() - 0.5) * 0.5, 4.2, 2.25];
          const mid: V3 = [gx + (rnd() - 0.5) * 2.2, 2.6 + rnd() * 1.4, 0.7 + rnd() * 1.0];
          const toHood = plant.qTotalM3h > 1 && rnd() < plant.qLevM3h / plant.qTotalM3h;
          if (toHood) spawn('air', [start, mid, [2.8 + (rnd() - 0.5) * 0.6, 2.9 + (rnd() - 0.5) * 0.5, 1.45], ...HOOD_ROUTE, ...DUCT_OUT], base);
          else {
            const ex = Math.abs(mid[0] - 1.5) < Math.abs(mid[0] - 5.6) ? 1.5 : 5.6;
            spawn('air', [start, mid, [ex, 1.15, 1.9], [ex, 1, 2.3], ...DUCT_OUT], base);
          }
        }
        // Dust: only while the crusher actually runs; captured share follows the modeled efficiency.
        if (sim.control.crusherRunning) {
          dustDebt += dt * 5 * Math.min(4, sim.inputs.dustGenMultiplier);
          while (dustDebt >= 1) {
            dustDebt -= 1;
            const start: V3 = [2.8 + (rnd() - 0.5) * 0.3, 2.9 + (rnd() - 0.5) * 0.3, 1.12];
            if (rnd() < plant.captureEff) spawn('dust', [start, ...HOOD_ROUTE, [8.9, 1, 2.3], [9.3 + rnd() * 2, 1, 2.3]], base * 1.1);
            else {
              const drift: V3 = [2.8 + (rnd() - 0.5) * 3.4, 2.9 + (rnd() - 0.3) * 2.4, 0.9 + rnd() * 1.1];
              const ex = Math.abs(drift[0] - 1.5) < Math.abs(drift[0] - 5.6) ? 1.5 : 5.6;
              spawn('dust', [start, drift, [ex, 1.15, 1.9], [ex, 1, 2.3], [8.9, 1, 2.3], [9.3, 1, 2.3]], Math.max(0.12, base * 0.35));
            }
          }
        } else dustDebt = 0;
      }

      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i]!;
        const node = nodes[i]!;
        if (!p.alive) {
          if (node.style.display !== 'none') node.style.display = 'none';
          continue;
        }
        if (running) {
          let move = p.speed * dt * (p.seg >= p.path.length - 4 ? 2 : 1);
          while (move > 0 && p.alive) {
            const a = p.path[p.seg]!;
            const b = p.path[p.seg + 1];
            if (!b) {
              p.alive = false;
              break;
            }
            const len = Math.max(1e-6, dist(a, b));
            const remaining = (1 - p.u) * len;
            if (move >= remaining) {
              move -= remaining;
              p.seg += 1;
              p.u = 0;
            } else {
              p.u += move / len;
              move = 0;
            }
          }
          if (p.seg >= p.path.length - 1) p.alive = false;
        }
        if (!p.alive) {
          node.style.display = 'none';
          continue;
        }
        const a = p.path[p.seg]!;
        const b = p.path[p.seg + 1]!;
        const x = a[0] + (b[0] - a[0]) * p.u;
        const y = a[1] + (b[1] - a[1]) * p.u;
        const z = a[2] + (b[2] - a[2]) * p.u;
        node.style.display = '';
        node.setAttribute('cx', px(x, y).toFixed(1));
        node.setAttribute('cy', py(x, y, z).toFixed(1));
        const cleaned = x > 11.6;
        const cls = p.kind === 'dust' ? 'p-dust' : cleaned ? 'p-clean' : 'p-air';
        if (node.getAttribute('class') !== cls) node.setAttribute('class', cls);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      for (const node of nodes) node.style.display = 'none';
    };
  }, [groupRef, enabled]);
}

/** Static arrows shown instead of particles when motion is reduced or airflow layer is simplified. */
function FlowArrows() {
  const arrow = (a: V3, b: V3, key: string, cls = ''): ReactNode => (
    <line key={key} className={`flow-arrow ${cls}`} x1={px(a[0], a[1])} y1={py(a[0], a[1], a[2])} x2={px(b[0], b[1])} y2={py(b[0], b[1], b[2])} markerEnd="url(#arrowhead)" />
  );
  return (
    <g>
      {arrow([2, 4.2, 2.2], [2.2, 3.4, 1.2], 's1')}
      {arrow([6, 4.2, 2.2], [5.8, 3.2, 1.2], 's2')}
      {arrow([5.7, 2.6, 1.3], [5.6, 1.3, 2.0], 'g2')}
      {arrow([1.8, 2.6, 1.3], [1.5, 1.3, 2.0], 'g1')}
      {arrow([2.8, 2.9, 1.15], [2.8, 2.9, 1.5], 'h', 'flow-arrow-dust')}
      {arrow([4, 1, 2.6], [7, 1, 2.6], 'd')}
      {arrow([13.15, 1, 4.5], [13.15, 1, 5.1], 'o')}
    </g>
  );
}

const worstOf = (a: Status, b: Status): Status => {
  const order: Status[] = ['normal', 'unverified', 'warning', 'offline', 'critical'];
  return order.indexOf(a) >= order.indexOf(b) ? a : b;
};

const EQ_IDS = Object.keys(EQUIPMENT) as EquipmentId[];

export function LabTwin() {
  const { t, lang } = useT();
  const sim = useApp((s) => s.sim);
  const cfg = useApp((s) => s.cfg);
  const selected = useApp((s) => s.selected);
  const reduced = usePrefersReducedMotion();
  const [layers, setLayers] = useState<Record<Layer, boolean>>({ structure: true, ducts: true, airflow: true, sensors: true, labels: true });
  const [view, setView] = useState({ k: 1, cx: VB_W / 2, cy: VB_H / 2 });
  const svgRef = useRef<SVGSVGElement | null>(null);
  const particleRef = useRef<SVGGElement | null>(null);
  const drag = useRef<{ x: number; y: number; cx: number; cy: number; moved: boolean } | null>(null);

  useParticles(particleRef, layers.airflow && !reduced);

  const m = useMemo(() => deriveMeasurements(sim.sensors, cfg), [sim.sensors, cfg]);
  const statusKey = useMemo(() => {
    const out = {} as Record<EquipmentId, Status>;
    for (const id of EQ_IDS) out[id] = equipmentLive(id, sim, cfg, m).status;
    out.sensFilterDp = worstOf(out.sensFilterDp, 'normal');
    return JSON.stringify(out);
  }, [sim, cfg, m]);

  const clampView = useCallback((k: number, cx: number, cy: number) => {
    const kk = Math.min(3, Math.max(1, k));
    const halfW = VB_W / (2 * kk);
    const halfH = VB_H / (2 * kk);
    return { k: kk, cx: Math.min(VB_W - halfW, Math.max(halfW, cx)), cy: Math.min(VB_H - halfH, Math.max(halfH, cy)) };
  }, []);

  // Wheel zoom needs a non-passive listener; it is removed on unmount.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault();
      setView((v) => clampView(v.k * (e.deltaY < 0 ? 1.12 : 1 / 1.12), v.cx, v.cy));
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [clampView]);

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>): void => {
    drag.current = { x: e.clientX, y: e.clientY, cx: view.cx, cy: view.cy, moved: false };
  };
  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>): void => {
    const d = drag.current;
    const svg = svgRef.current;
    if (!d || !svg || view.k === 1) return;
    const scale = VB_W / view.k / svg.clientWidth;
    const dx = (e.clientX - d.x) * scale;
    const dy = (e.clientY - d.y) * scale;
    if (Math.abs(dx) + Math.abs(dy) > 2) d.moved = true;
    setView(clampView(view.k, d.cx - dx, d.cy - dy));
  };
  const onKeyDown = (e: KeyboardEvent<SVGSVGElement>): void => {
    const pan = 30 / view.k;
    const map: Record<string, () => void> = {
      '+': () => setView((v) => clampView(v.k * 1.2, v.cx, v.cy)),
      '=': () => setView((v) => clampView(v.k * 1.2, v.cx, v.cy)),
      '-': () => setView((v) => clampView(v.k / 1.2, v.cx, v.cy)),
      '0': () => setView({ k: 1, cx: VB_W / 2, cy: VB_H / 2 }),
      ArrowLeft: () => setView((v) => clampView(v.k, v.cx - pan, v.cy)),
      ArrowRight: () => setView((v) => clampView(v.k, v.cx + pan, v.cy)),
      ArrowUp: () => setView((v) => clampView(v.k, v.cx, v.cy - pan)),
      ArrowDown: () => setView((v) => clampView(v.k, v.cx, v.cy + pan)),
      Escape: () => actions.select(null),
    };
    const fn = map[e.key];
    if (fn) {
      e.preventDefault();
      fn();
    }
  };

  const vb = `${(view.cx - VB_W / (2 * view.k)).toFixed(1)} ${(view.cy - VB_H / (2 * view.k)).toFixed(1)} ${(VB_W / view.k).toFixed(1)} ${(VB_H / view.k).toFixed(1)}`;
  const chip = (at: V3, text: string, status: Status, dx = 0, dy = 0): ReactNode => {
    const x = px(at[0], at[1]) + dx;
    const y = py(at[0], at[1], at[2]) + dy;
    const w = text.length * 5.6 + 10;
    return (
      <g className={`chip chip-${status}`} aria-hidden="true">
        <rect x={x - w / 2} y={y - 8} width={w} height={15} rx={3} />
        <text x={x} y={y + 3} textAnchor="middle" direction="ltr">
          {text}
        </text>
      </g>
    );
  };
  const st = JSON.parse(statusKey) as Record<EquipmentId, Status>;
  const fill = (id: 'prefilter' | 'hepa' | 'carbon', x0: number, x1: number): ReactNode => {
    const level = id === 'prefilter' ? sim.plant.prefilter.loading : id === 'hepa' ? sim.plant.hepa.loading : sim.plant.carbon.saturation;
    const z1 = 1.85 + 0.9 * Math.min(1, Math.max(0, level));
    return <polygon className={`fill-level fill-${st[id]}`} points={poly([x0, 1.45, 1.85], [x1, 1.45, 1.85], [x1, 1.45, z1], [x0, 1.45, z1])} />;
  };

  return (
    <div className="twin">
      <div className="twin-toolbar">
        <fieldset className="layer-toggles">
          <legend>{t('layers')}</legend>
          {LAYERS.map((layer) => (
            <label key={layer} className="chk">
              <input type="checkbox" checked={layers[layer]} onChange={(e) => setLayers((l) => ({ ...l, [layer]: e.target.checked }))} data-testid={`layer-${layer}`} />
              <span>{t(`layer.${layer}`)}</span>
            </label>
          ))}
        </fieldset>
        <div className="twin-zoom">
          <button type="button" className="btn btn-icon" onClick={() => setView((v) => clampView(v.k / 1.25, v.cx, v.cy))} aria-label={t('zoomOut')} title={t('zoomOut')}>
            −
          </button>
          <button type="button" className="btn btn-icon" onClick={() => setView((v) => clampView(v.k * 1.25, v.cx, v.cy))} aria-label={t('zoomIn')} title={t('zoomIn')}>
            +
          </button>
          <button type="button" className="btn" onClick={() => setView({ k: 1, cx: VB_W / 2, cy: VB_H / 2 })} data-testid="reset-view">
            {t('resetView')}
          </button>
        </div>
      </div>
      <svg
        ref={svgRef}
        className={`twin-svg ${view.k > 1 ? 'twin-pannable' : ''}`}
        viewBox={vb}
        role="group"
        aria-label={t('twin')}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => (drag.current = null)}
        onPointerLeave={() => (drag.current = null)}
        onClick={() => {
          if (!drag.current?.moved) actions.select(null);
        }}
        data-testid="lab-twin"
        data-zoom={view.k.toFixed(2)}
      >
        <defs>
          <pattern id="blueprint" width="18" height="18" patternUnits="userSpaceOnUse">
            <path d="M18 0H0V18" fill="none" className="bp-line" />
          </pattern>
          <marker id="arrowhead" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
            <path d="M0 0 8 4 0 8Z" className="arrowhead" />
          </marker>
        </defs>
        <rect x={-200} y={-200} width={VB_W + 400} height={VB_H + 400} fill="url(#blueprint)" />
        <Scene layers={layers} selected={selected} statusKey={statusKey} lang={lang} occupants={sim.inputs.occupants} crusherRunning={sim.control.crusherRunning} />
        {layers.structure && (
          <g className="fills" aria-hidden="true">
            {fill('prefilter', 8.95, 9.65)}
            {fill('carbon', 9.8, 10.6)}
            {fill('hepa', 10.8, 11.6)}
          </g>
        )}
        {layers.airflow && reduced && <FlowArrows />}
        <g ref={particleRef} className="particles" aria-hidden="true" style={{ display: layers.airflow && !reduced ? undefined : 'none' }}>
          {Array.from({ length: POOL }, (_, i) => (
            <circle key={i} r={1.7} style={{ display: 'none' }} />
          ))}
        </g>
        {layers.labels && (
          <g className="chips">
            {chip([3.25, 2.9, 1.67], `${fmt(m.hoodVel, 2)} m/s`, st.hood, 34, -2)}
            {chip([5, 4, 0], `${fmt(m.roomDp, 1)} Pa`, st.sensRoomDp, 0, 0)}
            {chip([5, 4, 0], `${fmt(m.ach, 1)} ACH`, st.generalExhaust, 0, 18)}
            {chip(ANCHOR.fan, `${fmt(m.fanSpeed === null ? null : m.fanSpeed * 100, 0)} %`, st.fan, 0, 66)}
            {chip(ANCHOR.sensDust, `${fmt(m.dust, 2)} mg/m³`, st.sensDust, 0, -18)}
          </g>
        )}
      </svg>
      <p className="twin-note">{t('twinNote')}</p>
    </div>
  );
}

export function Inspector() {
  const { t, tr, tp } = useT();
  const selected = useApp((s) => s.selected);
  const sim = useApp((s) => s.sim);
  const cfg = useApp((s) => s.cfg);
  if (!selected) {
    return (
      <div className="inspector inspector-empty" data-testid="inspector">
        <h3>{t('inspect')}</h3>
        <p>{t('inspectHint')}</p>
      </div>
    );
  }
  const info = EQUIPMENT[selected];
  const live = equipmentLive(selected, sim, cfg);
  return (
    <div className="inspector" data-testid="inspector" aria-live="polite">
      <header>
        <h3 data-testid="inspector-name">{tr(info.name)}</h3>
        <span className={`badge badge-${live.status}`} data-testid="inspector-status">
          {tp(STATUS_NAMES[live.status])}
        </span>
        <button type="button" className="btn btn-icon" onClick={() => actions.select(null)} aria-label={t('close')}>
          ×
        </button>
      </header>
      <dl>
        <dt>{t('function')}</dt>
        <dd>{tr(info.fn)}</dd>
        <dt>{t('readings')}</dt>
        <dd>
          <ul className="reading-list">
            {live.readings.map((r) => (
              <li key={r.label.en} className={`reading reading-${r.status}`}>
                <span>{tr(r.label)}</span>
                <bdi dir="ltr" className="num">
                  {r.text ? tr(r.text) : `${fmt(r.value, r.decimals)} ${r.unit}`}
                </bdi>
              </li>
            ))}
          </ul>
        </dd>
        <dt>{t('maintenance')}</dt>
        <dd>{tr(live.maintenance)}</dd>
        <dt>{t('explanation')}</dt>
        <dd>{tr(info.note)}</dd>
      </dl>
    </div>
  );
}

