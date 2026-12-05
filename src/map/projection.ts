import type { Position } from '../simulation/types';

// Local simulation coordinates keep travel times independent of the map renderer.
const originLongitude = 103.6;
const originLatitude = 1.43;
const longitudePerStep = .00045;
const latitudePerStep = .00028;

export function positionAt(longitude: number, latitude: number): Position {
  return { x: (longitude - originLongitude) / longitudePerStep, y: (originLatitude - latitude) / latitudePerStep };
}

export function mapCoordinate({ x, y }: Position): [number, number] {
  return [originLongitude + x * longitudePerStep, originLatitude - y * latitudePerStep];
}
