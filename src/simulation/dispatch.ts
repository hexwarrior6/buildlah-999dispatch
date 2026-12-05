import type { Agency, Position, ResourceRequirement, ResponseUnitType, UnitDefinition, UnitView } from './types';

const agencies: Record<ResponseUnitType, Agency> = {
  police: 'SPF', traffic_police: 'SPF', ambulance: 'SCDF',
  fire: 'SCDF', red_rhino: 'SCDF', rescue: 'SCDF',
};

type Assignment = {
  incidentId: string;
  startedAtMs: number;
  arrivesAtMs: number;
  destination: Position;
  route: readonly Position[];
  cumulative: number[];
};

export type FleetUnit = UnitDefinition & { assignment?: Assignment };

export function routeDistances(points: readonly Position[]) {
  const cumulative = [0];
  for (let i = 1; i < points.length; i++) {
    cumulative.push(cumulative[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  }
  return cumulative;
}

export function onScene(unit: FleetUnit, now: number) {
  return unit.assignment !== undefined && now >= unit.assignment.arrivesAtMs;
}

function routeProgress(unit: FleetUnit, now: number) {
  const trip = unit.assignment;
  if (!trip) return { position: unit.position, next: 0 };
  if (now >= trip.arrivesAtMs) return { position: trip.destination, next: trip.route.length };
  const { route, cumulative } = trip;
  const distance = cumulative[cumulative.length - 1] * ((now - trip.startedAtMs) / (trip.arrivesAtMs - trip.startedAtMs));
  let low = 1, high = route.length - 1;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (cumulative[middle] <= distance) low = middle + 1;
    else high = middle;
  }
  const a = route[low - 1], b = route[low];
  const span = cumulative[low] - cumulative[low - 1];
  const t = span ? (distance - cumulative[low - 1]) / span : 0;
  return { position: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, next: low };
}

export function release(unit: FleetUnit, now: number) {
  unit.position = routeProgress(unit, now).position;
  delete unit.assignment;
}

export function unitView(unit: FleetUnit, now: number): UnitView {
  const { id, type, base, speed, assignment } = unit;
  const { position: { x, y }, next } = routeProgress(unit, now);
  const common = { id, type, base, speed, agency: agencies[type], position: { x, y } };
  if (!assignment) return { ...common, status: 'available' };
  const { incidentId, arrivesAtMs, destination } = assignment;
  if (onScene(unit, now)) return { ...common, status: 'on_scene', incidentId, etaMs: 0 };
  return { ...common, status: 'en_route', incidentId, etaMs: arrivesAtMs - now, destination: { ...destination }, remainingRoute: [{ x, y }, ...assignment.route.slice(next).map(p => ({ ...p }))] };
}

export function countCovered(requirements: readonly ResourceRequirement[], types: Iterable<ResponseUnitType>) {
  const counts = new Map<ResponseUnitType, number>();
  for (const type of types) counts.set(type, (counts.get(type) ?? 0) + 1);
  return requirements.reduce((sum, { type, count }) => sum + Math.min(count, counts.get(type) ?? 0), 0);
}
