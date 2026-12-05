import type { FeatureCollection, Point } from 'geojson';
import type { Map as SectorMap, SymbolLayerSpecification } from 'maplibre-gl';
import type { UnitView, Position } from '../simulation';
import { mapCoordinate } from './projection';
import { roadRoute } from './roadNetwork';

// Real road-network patrol loops around each patrolling unit's Singapore sector
const PATROL_WAYPOINTS: Record<string, readonly Position[]> = {
  'P-12': [
    { x: 267.55, y: 261.78 },
    { x: 317.33, y: 346.07 },
    { x: 360, y: 295 },
  ],
  'P-18': [
    { x: 267.55, y: 261.78 },
    { x: 335, y: 215 },
    { x: 390, y: 270 },
  ],
  'P-24': [
    { x: 548.88, y: 507.85 },
    { x: 461.77, y: 484.28 },
    { x: 515, y: 430 },
  ],
  'T-07': [
    { x: 548.88, y: 507.85 },
    { x: 615, y: 455 },
    { x: 575, y: 395 },
  ],
  'T-02': [
    { x: 707.33, y: 346.78 },
    { x: 651.33, y: 383.92 },
    { x: 767.11, y: 274.64 },
  ],
  'R-04': [
    { x: 532.22, y: 196.07 },
    { x: 553.33, y: 278.57 },
    { x: 485, y: 235 },
  ],
};

const patrolLoopCache = new Map<string, readonly Position[]>();

function getPatrolLoop(unitId: string): readonly Position[] | null {
  if (patrolLoopCache.has(unitId)) return patrolLoopCache.get(unitId)!;
  const pts = PATROL_WAYPOINTS[unitId];
  if (!pts || pts.length < 2) return null;
  const full: Position[] = [];
  for (let i = 0; i < pts.length; i++) {
    const seg = roadRoute(pts[i], pts[(i + 1) % pts.length]);
    for (let j = i === 0 ? 0 : 1; j < seg.length; j++) {
      full.push(seg[j]);
    }
  }
  patrolLoopCache.set(unitId, full);
  return full;
}

function sampleLoop(
  loop: readonly Position[],
  distance: number,
): { position: Position; toward: Position } {
  const segLengths: number[] = [];
  let total = 0;
  for (let i = 0; i < loop.length - 1; i++) {
    const len = Math.hypot(
      loop[i + 1].x - loop[i].x,
      loop[i + 1].y - loop[i].y,
    );
    segLengths.push(len);
    total += len;
  }
  if (total <= 0) return { position: loop[0], toward: loop[0] };
  let rem = ((distance % total) + total) % total;
  for (let i = 0; i < segLengths.length; i++) {
    const len = segLengths[i];
    if (rem <= len || i === segLengths.length - 1) {
      const t = len > 0 ? rem / len : 0;
      const a = loop[i];
      const b = loop[i + 1];
      return {
        position: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t },
        toward: b,
      };
    }
    rem -= len;
  }
  return { position: loop[0], toward: loop[1] ?? loop[0] };
}

const badgeSize = 192;
const iconSize = 40 / badgeSize;
const labelSize = 10.5;
const labelHalo = 1.6;

function badgePalette(type: string) {
  if (type === 'ambulance') {
    return {
      border: '#28e6a0',
      glow: 'rgba(40, 230, 160, 0.22)',
      bgTop: '#0d2928',
      bgBot: '#06151c',
    };
  }
  if (type === 'fire' || type === 'red_rhino' || type === 'rescue') {
    return {
      border: '#ff5263',
      glow: 'rgba(255, 82, 99, 0.24)',
      bgTop: '#2c121d',
      bgBot: '#130b16',
    };
  }
  return {
    border: '#38bdf8',
    glow: 'rgba(56, 189, 248, 0.22)',
    bgTop: '#0d243b',
    bgBot: '#071322',
  };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export const fleetLayers: SymbolLayerSpecification[] = [
  {
    id: 'fleet-bodies',
    type: 'symbol',
    source: 'fleet',
    layout: {
      'icon-image': ['get', 'sprite'],
      'icon-size': iconSize,
      'icon-rotate': 0,
      'icon-anchor': 'center',
      'icon-rotation-alignment': 'viewport',
      'icon-pitch-alignment': 'viewport',
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
      'symbol-sort-key': ['get', 'priority'],
      'text-field': ['get', 'label'],
      'text-font': ['Arial'],
      'text-size': labelSize,
      'text-anchor': 'top',
      'text-justify': 'center',
      'text-max-width': 24,
      'text-rotation-alignment': 'viewport',
      'text-pitch-alignment': 'viewport',
      'text-offset': [0, 1.45],
      'text-allow-overlap': true,
      'text-ignore-placement': true,
    },
    paint: {
      'text-color': [
        'case',
        ['get', 'selected'],
        '#7ce8ff',
        ['==', ['get', 'status'], 'on_scene'],
        '#68f2b8',
        '#e8f4fc',
      ],
      'text-halo-color': '#040e1a',
      'text-halo-width': labelHalo,
    },
  },
];

export async function loadFleetSprites(
  map: SectorMap,
  types: readonly string[],
  disposed: () => boolean,
) {
  await Promise.all(
    types.map(async (type) => {
      const { data } = await map.loadImage('/art/' + type + '-side.webp');
      if (disposed()) return;
      const palette = badgePalette(type);
      const canvas = document.createElement('canvas');
      canvas.width = badgeSize;
      canvas.height = badgeSize;
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

      const renderBadge = (flipEast: boolean) => {
        ctx.clearRect(0, 0, badgeSize, badgeSize);
        const pad = 16;
        const size = badgeSize - pad * 2;

        // Subtle outer glow
        ctx.save();
        ctx.shadowColor = palette.border;
        ctx.shadowBlur = 18;
        drawRoundedRect(ctx, pad, pad, size, size, 26);
        const grad = ctx.createLinearGradient(0, pad, 0, pad + size);
        grad.addColorStop(0, palette.bgTop);
        grad.addColorStop(1, palette.bgBot);
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.restore();

        // Crisp tactical square border
        drawRoundedRect(ctx, pad, pad, size, size, 26);
        ctx.lineWidth = 7;
        ctx.strokeStyle = palette.border;
        ctx.stroke();

        // Subtle inner top highlight
        drawRoundedRect(ctx, pad + 6, pad + 6, size - 12, size - 12, 20);
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
        ctx.stroke();

        // Draw vehicle centered inside tactical square
        ctx.save();
        if (flipEast) {
          ctx.translate(badgeSize, 0);
          ctx.scale(-1, 1);
        }
        const inset = 22;
        ctx.drawImage(
          data,
          inset,
          inset,
          badgeSize - inset * 2,
          badgeSize - inset * 2,
        );
        ctx.restore();

        return ctx.getImageData(0, 0, badgeSize, badgeSize);
      };

      map.addImage(type + '-west', renderBadge(false));
      map.addImage(type + '-east', renderBadge(true));
    }),
  );
}

export type VehiclePose = { rotation: number; east: boolean };

function streetPose(
  from: Position,
  toward: Position,
  previous?: VehiclePose,
): VehiclePose | undefined {
  const [lng, lat] = mapCoordinate(from),
    [nextLng, nextLat] = mapCoordinate(toward);
  const dx = (nextLng - lng) * Math.cos((lat * Math.PI) / 180);
  const dy = lat - nextLat;
  if (!dx && !dy) return;
  const degrees = (Math.atan2(dy, dx) * 180) / Math.PI;
  const east =
    previous && Math.abs(dx) < 0.15 * Math.abs(dy) ? previous.east : dx >= 0;
  return { east, rotation: east ? degrees : degrees - (degrees >= 0 ? 180 : -180) };
}

export function fleetFeatures(
  units: readonly UnitView[],
  selected: string,
  poses: Map<string, VehiclePose>,
  timeMs = 0,
): FeatureCollection<Point> {
  const stops = new Map<
    string,
    { unit: UnitView; displayPos: Position; patrolling: boolean }[]
  >();
  for (let idx = 0; idx < units.length; idx++) {
    const unit = units[idx];
    let displayPos = unit.position;
    let patrolling = false;

    if (unit.status === 'en_route' && unit.remainingRoute[1]) {
      const pose = streetPose(
        unit.position,
        unit.remainingRoute[1],
        poses.get(unit.id),
      );
      if (pose) poses.set(unit.id, pose);
    } else if (unit.status === 'available' && timeMs > 0) {
      const loop = getPatrolLoop(unit.id);
      if (loop && loop.length > 1) {
        patrolling = true;
        // Gentle cruise speed along real roads with per-unit phase offset
        const phaseOffset = idx * 47;
        const cruiseDist = (timeMs / 1000) * (unit.speed * 0.08) + phaseOffset;
        const sample = sampleLoop(loop, cruiseDist);
        displayPos = sample.position;
        const pose = streetPose(
          sample.position,
          sample.toward,
          poses.get(unit.id),
        );
        if (pose) poses.set(unit.id, pose);
      }
    }

    const key = Math.round(displayPos.x) + ',' + Math.round(displayPos.y);
    const entry = { unit, displayPos, patrolling };
    const peers = stops.get(key);
    if (peers) peers.push(entry);
    else stops.set(key, [entry]);
  }

  return {
    type: 'FeatureCollection',
    features: Array.from(stops.values(), (peers) => {
      const primary =
        peers.find((p) => p.unit.id === selected) ?? peers[0];
      const { unit, displayPos, patrolling } = primary;
      const pose = poses.get(unit.id) ?? { rotation: 0, east: false };
      const ids = peers.map((p) => p.unit.id);
      const status =
        unit.status === 'en_route'
          ? `ETA ${Math.ceil(unit.etaMs / 1000)}s`
          : unit.status === 'on_scene'
            ? 'ON SCENE'
            : patrolling
              ? 'PATROL'
              : '';
      return {
        type: 'Feature',
        id: unit.id,
        geometry: { type: 'Point', coordinates: mapCoordinate(displayPos) },
        properties: {
          ids: ids.join(' '),
          sprite: unit.type + (pose.east ? '-east' : '-west'),
          rotation: pose.rotation,
          selected: unit.id === selected,
          priority: unit.id === selected ? 2 : status ? 1 : 0,
          status: unit.status,
          label: ids.join(' / ') + (status ? '\n' + status : ''),
        },
      };
    }),
  };
}
