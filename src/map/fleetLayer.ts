import type { FeatureCollection, Point } from 'geojson';
import type { Map as SectorMap, SymbolLayerSpecification } from 'maplibre-gl';
import type { UnitView, Position } from '../simulation';
import { mapCoordinate } from './projection';

const spriteWidth = 192;

// Vehicle icons, call signs and their offset are fixed screen sizes, so a label
// stays glued to its vehicle instead of growing or drifting as the map zooms.
const iconSize = 24 / spriteWidth;
const labelSize = 11;
const labelHalo = 1.2;

export const fleetLayers: SymbolLayerSpecification[] = [
  {
    id: 'fleet-bodies', type: 'symbol', source: 'fleet',
    layout: {
      'icon-image': ['get', 'sprite'],
      'icon-size': iconSize,
      'icon-rotate': ['get', 'rotation'],
      'icon-anchor': 'center',
      'icon-rotation-alignment': 'map',
      'icon-pitch-alignment': 'map',
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
      'symbol-sort-key': ['get', 'priority'],
      'text-field': ['get', 'label'], 'text-font': ['Arial'], 'text-size': labelSize,
      'text-anchor': 'top', 'text-justify': 'center', 'text-max-width': 32,
      'text-rotation-alignment': 'viewport', 'text-pitch-alignment': 'map',
      // Offsets are in em, so the call sign keeps one fixed gap below the body.
      'text-offset': [0, .75],
      'text-allow-overlap': true, 'text-ignore-placement': true,
    },
    paint: {
      'text-color': ['case', ['get', 'selected'], '#a8eeff', ['==', ['get', 'status'], 'on_scene'], '#98efca', '#e2eff8'],
      'text-halo-color': '#05192b', 'text-halo-width': labelHalo,
    },
  },
];

export async function loadFleetSprites(map: SectorMap, types: readonly string[], disposed: () => boolean) {
  await Promise.all(types.map(async type => {
    const { data } = await map.loadImage('/art/' + type + '-side.webp');
    if (disposed()) return;
    // The source artwork is centered on square transparent canvases, facing west.
    const canvas = document.createElement('canvas');
    canvas.width = spriteWidth;
    canvas.height = 136;
    const ctx = canvas.getContext('2d')!;
    const y = (canvas.height - spriteWidth) / 2;
    ctx.drawImage(data, 0, y, spriteWidth, spriteWidth);
    map.addImage(type + '-west', ctx.getImageData(0, 0, canvas.width, canvas.height));
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(data, 0, y, spriteWidth, spriteWidth);
    map.addImage(type + '-east', ctx.getImageData(0, 0, canvas.width, canvas.height));
  }));
}

export type VehiclePose = { rotation: number; east: boolean };

function streetPose(from: Position, toward: Position, previous?: VehiclePose): VehiclePose | undefined {
  const [lng, lat] = mapCoordinate(from), [nextLng, nextLat] = mapCoordinate(toward);
  const dx = (nextLng - lng) * Math.cos(lat * Math.PI / 180);
  const dy = lat - nextLat;
  if (!dx && !dy) return;
  const degrees = Math.atan2(dy, dx) * 180 / Math.PI;
  // Keep the same side visible on nearly north/south streets as their tangent bends.
  const east = previous && Math.abs(dx) < .15 * Math.abs(dy) ? previous.east : dx >= 0;
  return { east, rotation: east ? degrees : degrees - (degrees >= 0 ? 180 : -180) };
}

export function fleetFeatures(units: readonly UnitView[], selected: string, poses: Map<string, VehiclePose>): FeatureCollection<Point> {
  const stops = new Map<string, UnitView[]>();
  for (const unit of units) {
    if (unit.status === 'en_route' && unit.remainingRoute[1]) {
      const pose = streetPose(unit.position, unit.remainingRoute[1], poses.get(unit.id));
      if (pose) poses.set(unit.id, pose);
    }
    const key = unit.position.x + ',' + unit.position.y;
    const peers = stops.get(key);
    if (peers) peers.push(unit);
    else stops.set(key, [unit]);
  }

  return { type: 'FeatureCollection', features: Array.from(stops.values(), peers => {
    const unit = peers.find(u => u.id === selected) ?? peers[0];
    const pose = poses.get(unit.id) ?? { rotation: 0, east: false };
    const ids = peers.map(u => u.id);
    const status = unit.status === 'en_route' ? 'En route' : unit.status === 'on_scene' ? 'On scene' : '';
    return {
      type: 'Feature', id: unit.id,
      geometry: { type: 'Point', coordinates: mapCoordinate(unit.position) },
      properties: {
        ids: ids.join(' '), sprite: unit.type + (pose.east ? '-east' : '-west'), rotation: pose.rotation,
        selected: unit.id === selected, priority: unit.id === selected ? 2 : status ? 1 : 0, status: unit.status,
        label: ids.join(' / ') + (status ? '\n' + status : ''),
      },
    };
  }) };
}
