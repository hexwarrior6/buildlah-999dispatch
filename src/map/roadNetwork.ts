import data from '../content/dispatch-roads.json';
import { positionAt } from './projection';
import type { Position } from '../simulation/types';

const nodes = data.nodes.map(([lng, lat]) => positionAt(lng, lat));
const neighbors = nodes.map((): number[] => []);
for (const [a, b] of data.edges) {
  neighbors[a].push(b);
  neighbors[b].push(a);
}

// In Singapore a degree of longitude is nearly as long as a degree of latitude.
function roadDistance(a: Position, b: Position) {
  return Math.hypot((a.x - b.x) * .00045, (a.y - b.y) * .00028);
}

function nearestNode(position: Position) {
  let best = 0, distance = Infinity;
  nodes.forEach((node, index) => {
    const d = roadDistance(node, position);
    if (d < distance) { best = index; distance = d; }
  });
  return best;
}

export function roadAccess(position: Position): Position {
  return { ...nodes[nearestNode(position)] };
}

function directionsTo(target: number) {
  const distance = new Float64Array(nodes.length).fill(Infinity);
  const next = new Int32Array(nodes.length).fill(-1);
  distance[target] = 0;
  const open = new Set([target]);
  while (open.size) {
    let current = -1;
    for (const id of open) {
      if (current < 0 || distance[id] < distance[current]) current = id;
    }
    open.delete(current);
    for (const id of neighbors[current]) {
      const d = distance[current] + roadDistance(nodes[current], nodes[id]);
      if (d >= distance[id]) continue;
      next[id] = current;
      distance[id] = d;
      open.add(id);
    }
  }
  return { next, distance };
}

const directionCache = new Map<number, ReturnType<typeof directionsTo>>();

export function roadRoute(from: Position, to: Position): Position[] {
  const target = nearestNode(to);
  const directions = directionCache.get(target) ?? directionsTo(target);
  directionCache.set(target, directions);
  let cursor = nearestNode(from);
  if (roadDistance(nodes[cursor], from) > 1e-10) {
    // Recall leaves the vehicle inside its last street segment. Either end may
    // be the better exit for the new call, including a U-turn on this street.
    let closest = Infinity;
    for (const [a, b] of data.edges) {
      const start = nodes[a], end = nodes[b];
      const dx = end.x - start.x, dy = end.y - start.y;
      const t = Math.max(0, Math.min(1, ((from.x - start.x) * dx + (from.y - start.y) * dy) / (dx * dx + dy * dy)));
      const gap = Math.hypot(start.x + t * dx - from.x, start.y + t * dy - from.y);
      if (gap >= closest) continue;
      closest = gap;
      cursor = directions.distance[a] + roadDistance(start, from) <= directions.distance[b] + roadDistance(end, from) ? a : b;
    }
  }
  const path = [from];
  while (cursor !== -1) {
    const point = nodes[cursor];
    if (roadDistance(path[path.length - 1], point) > 0) path.push(point);
    cursor = directions.next[cursor];
  }
  return path.length > 1 ? path : [from, to];
}
