import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { defaultFleet, defaultScenarios } from '../src/content/singapore';
import { fleetFeatures } from '../src/map/fleetLayer';
import type { UnitView } from '../src/simulation';
import { mapCoordinate } from '../src/map/projection';
import { roadAccess, roadRoute } from '../src/map/roadNetwork';
import { createShift, restoreShift } from '../src/session/shift';

it('connects every station to every incident exclusively over streets in the rendered map', () => {
  const map = JSON.parse(readFileSync(new URL('../public/maps/singapore.geojson', import.meta.url), 'utf8'));
  function key(point: number[]) { return point.map(n => n.toFixed(6)).join(','); }
  const streets = new Set<string>();
  for (const { geometry } of map.features) {
    if (geometry.type !== 'MultiLineString') continue;
    for (const line of geometry.coordinates) {
      for (let i = 1; i < line.length; i++)
        streets.add([key(line[i - 1]), key(line[i])].sort().join('/'));
    }
  }
  for (const unit of defaultFleet) {
    for (const scenario of defaultScenarios) {
      const start = roadAccess(unit.position), end = roadAccess(scenario.truth.location.position);
      const path = roadRoute(start, end);
      expect(path[0]).toEqual(start);
      expect(path.at(-1)).toEqual(end);
      expect(path.length).toBeGreaterThan(2);
      const coords = path.map(p => key(mapCoordinate(p)));
      expect(coords.slice(1).every((b, i) => streets.has([coords[i], b].sort().join('/')))).toBe(true);
    }
  }
});

it('uses the remaining road distance for ETA and resumes a recalled vehicle at its exact road position', () => {
  const shift = createShift(), incident = shift.snapshot().incidents[0].id, unit = 'F-06';
  const vehicle = () => {
    const view = shift.snapshot().units.find(row => row.id === unit);
    if (view?.status !== 'en_route') throw new Error('Expected a responding vehicle');
    return view;
  };
  shift.submit({ type: 'call', incident, action: 'answer' });
  shift.submit({ type: 'disclose', incident, fact: 'location' });
  shift.submit({ type: 'dispatch', incident, unit });
  const original = vehicle();
  const distance = original.remainingRoute.slice(1).reduce((sum, point, i) =>
    sum + Math.hypot(point.x - original.remainingRoute[i].x, point.y - original.remainingRoute[i].y), 0);
  expect(original.etaMs).toBe(Math.ceil(distance / original.speed * 1000));
  shift.submit({ type: 'advance', milliseconds: 1379 });
  const moving = vehicle();
  expect(moving.remainingRoute.length).toBeLessThan(original.remainingRoute.length);
  shift.submit({ type: 'recall', incident, unit });
  shift.submit({ type: 'dispatch', incident, unit });
  expect(vehicle().remainingRoute).toEqual(moving.remainingRoute);
  expect(Math.abs(vehicle().etaMs - moving.etaMs)).toBeLessThanOrEqual(1);
  expect(restoreShift(shift.save()).snapshot()).toEqual(shift.snapshot());
  const legacy = restoreShift({ ...shift.save(), rules: 1 });
  expect(legacy.save().rules).toBe(1);
  const oldUnit = legacy.snapshot().units.find(row => row.id === unit);
  expect(oldUnit?.status === 'en_route' && oldUnit.remainingRoute.length).toBe(2);
});

it('draws the car at the current road coordinate and turns it with each street segment', () => {
  const base = createShift().snapshot().units[0];
  const a = base.position, b = {x: a.x + 1, y: a.y}, c = {x: b.x, y: b.y + 1};
  const car: UnitView = { ...base, status: 'en_route', incidentId: 'I-1', etaMs: 5000,
    destination: c, remainingRoute: [a, b, c] };
  const poses = new Map();
  const feature = (unit: UnitView) => fleetFeatures([unit], unit.id, poses).features[0];
  const east = feature(car);
  expect(east.geometry.coordinates).toEqual(mapCoordinate(a));
  expect(east.properties?.rotation).toBeCloseTo(0);
  expect(east.properties?.sprite).toBe(car.type + '-east');
  const south = feature({...car, position: b, remainingRoute: [b, c]});
  expect(south.geometry.coordinates).toEqual(mapCoordinate(b));
  expect(south.properties?.rotation).toBeCloseTo(90);
  expect(feature({...base, position: c}).properties?.rotation).toBeCloseTo(90);
});
