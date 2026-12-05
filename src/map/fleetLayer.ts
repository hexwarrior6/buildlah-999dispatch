import type { FeatureCollection, Point } from 'geojson';
import type { Map as SectorMap, SymbolLayerSpecification } from 'maplibre-gl';
import type { UnitView, Position } from '../simulation';
import { mapCoordinate } from './projection';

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
  const east =
    previous && Math.abs(dx) < 0.15 * Math.abs(dy) ? previous.east : dx >= 0;
  return { east, rotation: 0 };
}

export function fleetFeatures(
  units: readonly UnitView[],
  selected: string,
  poses: Map<string, VehiclePose>,
): FeatureCollection<Point> {
  const stops = new Map<string, UnitView[]>();
  for (const unit of units) {
    if (unit.status === 'en_route' && unit.remainingRoute[1]) {
      const pose = streetPose(
        unit.position,
        unit.remainingRoute[1],
        poses.get(unit.id),
      );
      if (pose) poses.set(unit.id, pose);
    }
    const key = unit.position.x + ',' + unit.position.y;
    const peers = stops.get(key);
    if (peers) peers.push(unit);
    else stops.set(key, [unit]);
  }

  return {
    type: 'FeatureCollection',
    features: Array.from(stops.values(), (peers) => {
      const unit = peers.find((u) => u.id === selected) ?? peers[0];
      const pose = poses.get(unit.id) ?? { rotation: 0, east: false };
      const ids = peers.map((u) => u.id);
      const status =
        unit.status === 'en_route'
          ? `ETA ${Math.ceil(unit.etaMs / 1000)}s`
          : unit.status === 'on_scene'
            ? 'ON SCENE'
            : '';
      return {
        type: 'Feature',
        id: unit.id,
        geometry: { type: 'Point', coordinates: mapCoordinate(unit.position) },
        properties: {
          ids: ids.join(' '),
          sprite: unit.type + (pose.east ? '-east' : '-west'),
          rotation: 0,
          selected: unit.id === selected,
          priority: unit.id === selected ? 2 : status ? 1 : 0,
          status: unit.status,
          label: ids.join(' / ') + (status ? '\n' + status : ''),
        },
      };
    }),
  };
}
