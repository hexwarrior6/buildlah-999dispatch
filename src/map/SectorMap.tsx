import { useEffect, useRef, useState } from 'react';
import {
  Map,
  Marker,
  Popup,
  ScaleControl,
  NavigationControl,
  setWorkerUrl,
  type GeoJSONSource,
  type StyleSpecification,
} from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { Position, WorldSnapshot } from '../simulation';
import { installZoomSteps, maxMapZoom, zoomLevels } from './zoomSteps';
import { fleetFeatures, fleetLayers, loadFleetSprites, type VehiclePose } from './fleetLayer';
import { mapCoordinate } from './projection';

setWorkerUrl(workerUrl);

const baseStyle: StyleSpecification = {
  version: 8,
  sources: {
    singapore: {
      type: 'geojson',
      data: '/maps/singapore.geojson',
      attribution:
        '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
    },
    fleet: { type: 'geojson', maxzoom: 17, data: { type: 'FeatureCollection', features: [] } },
    dispatchRoutes: {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    },
  },
  layers: [
    {
      id: 'land',
      type: 'background',
      paint: { 'background-color': '#092b45' },
    },
    {
      id: 'water',
      type: 'fill',
      source: 'singapore',
      filter: ['==', 'kind', 'water'],
      paint: { 'fill-color': '#041727' },
    },
    {
      id: 'parks',
      type: 'fill',
      source: 'singapore',
      filter: ['==', 'kind', 'park'],
      paint: { 'fill-color': '#113e48' },
    },
    {
      id: 'streets',
      type: 'line',
      source: 'singapore',
      filter: ['==', '$type', 'LineString'],
      paint: {
        'line-color': [
          'match',
          ['get', 'kind'],
          'expressway',
          '#4b9bc2',
          'arterial',
          '#26668d',
          'connector',
          '#245475',
          '#1b4768',
        ],
        'line-width': [
          'match',
          ['get', 'kind'],
          'expressway',
          2.1,
          'arterial',
          1.4,
          0.85,
        ],
      },
    },
    {
      id: 'route-glow',
      type: 'line',
      source: 'dispatchRoutes',
      paint: {
        'line-color': '#50d7ff',
        'line-width': 7,
        'line-opacity': 0.22,
        'line-blur': 3,
      },
    },
    {
      id: 'routes',
      type: 'line',
      source: 'dispatchRoutes',
      paint: {
        'line-color': '#78eafa',
        'line-width': 2,
        'line-opacity': 0.92,
      },
    },
    {
      id: 'districts',
      type: 'symbol',
      source: 'singapore',
      filter: ['==', 'kind', 'place'],
      layout: {
        'text-field': ['upcase', ['get', 'label']],
        'text-font': ['Arial'],
        'text-size': 11,
        'text-letter-spacing': 0.12,
        'text-padding': 10,
      },
      paint: {
        'text-color': '#bad6e7',
        'text-halo-color': '#082334',
        'text-halo-width': 2,
      },
    },
    ...fleetLayers,
  ],
};

function overlayPadding(mapElement: HTMLDivElement | null) {
  if (!mapElement || mapElement.clientWidth <= 900) return 26;
  const rail = mapElement.closest('.workspace')?.querySelector('.right-rail');
  return {
    left: 262,
    right: Math.ceil(rail?.getBoundingClientRect().width ?? 358) + 24,
    top: 60,
    bottom: 60,
  };
}

export default function SectorMap({
  world,
  selected,
  onSelect,
  frameIncident = false,
}: {
  world: WorldSnapshot;
  selected: string;
  frameIncident?: boolean;
  onSelect: (id: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<Map | null>(null);
  const markers = useRef(new globalThis.Map<string, Marker>());
  const poses = useRef(new globalThis.Map<string, VehiclePose>());
  const popup = useRef<Popup | null>(null);
  const fleetTypes = useRef([...new Set(world.units.map(unit => unit.type))]);
  const selectUnit = useRef(onSelect);
  useEffect(() => { selectUnit.current = onSelect; }, [onSelect]);
  const [zoom, setZoom] = useState<number>(zoomLevels[0]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!container.current) return;
    let disposed = false;
    let removeZoomSteps: (() => void) | undefined;
    try {
      map.current = new Map({
        container: container.current,
        style: baseStyle,
        minZoom: zoomLevels[0], maxZoom: maxMapZoom, zoomSnap: 1,
        scrollZoom: false, doubleClickZoom: false, touchZoomRotate: false, touchPitch: false,
        boxZoom: { boxZoomEnd: (map, p0, p1) => map.fitScreenCoordinates(p0, p1, map.getBearing(), { duration: 0 }) },
        fadeDuration: 0,
        bounds: [
          [103.67, 1.25],
          [103.98, 1.41],
        ],
        fitBoundsOptions: {
          padding: overlayPadding(container.current),
        },
        attributionControl: { compact: true },
      });
      const instance = map.current;
      removeZoomSteps = installZoomSteps(instance);
      const syncZoom = () => setZoom(instance.getZoom());
      syncZoom();
      instance.on('zoomend', syncZoom);
      map.current.addControl(
        new ScaleControl({ unit: 'metric' }),
        'bottom-left',
      );
      map.current.addControl(
        new NavigationControl({ showCompass: true, showZoom: false }),
        'bottom-right',
      );
      instance.once('load', async () => {
        try {
          await loadFleetSprites(instance, fleetTypes.current, () => disposed);
          if (!disposed) setReady(true);
        } catch {
          if (!disposed) setError(true);
        }
      });
      const hitLayers = ['fleet-bodies'];
      instance.on('mouseenter', hitLayers, () => { instance.getCanvas().style.cursor = 'pointer'; });
      instance.on('mouseleave', hitLayers, () => { instance.getCanvas().style.cursor = ''; });
      instance.on('click', hitLayers, event => {
        const feature = event.features?.[0];
        if (!feature || feature.geometry.type !== 'Point') return;
        const ids = String(feature.properties.ids).split(' ');
        popup.current?.remove();
        if (ids.length === 1) { selectUnit.current(ids[0]); return; }
        const list = document.createElement('div');
        list.className = 'station-crews';
        for (const id of ids) {
          const button = document.createElement('button');
          button.textContent = id;
          button.setAttribute('aria-label', 'Select ' + id);
          button.onclick = () => { selectUnit.current(id); popup.current?.remove(); };
          list.append(button);
        }
        popup.current = new Popup({ closeButton: false, offset: 8 })
          .setLngLat(feature.geometry.coordinates as [number, number]).setDOMContent(list).addTo(instance);
      });
      map.current.on('error', () => setError(true));
    } catch {
      setError(true);
    }
    return () => {
      markers.current.forEach(marker => marker.remove());
      markers.current.clear();
      disposed = true;
      removeZoomSteps?.();
      popup.current?.remove();
      poses.current.clear();
      map.current?.remove();
      map.current = null;
    };
  }, []);
  const framed = useRef('');
  useEffect(() => {
    if (!frameIncident) {
      framed.current = '';
      return;
    }
    const call = world.incidents[0];
    if (!ready || !call?.knowledge.location || framed.current === call.id)
      return;
    framed.current = call.id;
    const points = [
      call.knowledge.location.position,
      ...world.units
        .filter((unit) => unit.id === 'F-06' || unit.id === 'M-03')
        .map((unit) => unit.position),
    ].map(mapCoordinate);
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => y);
    map.current?.fitBounds(
      [
        [Math.min(...xs), Math.min(...ys)],
        [Math.max(...xs), Math.max(...ys)],
      ],
      {
        padding: overlayPadding(container.current),
        duration: 0,
        maxZoom: maxMapZoom,
      },
    );
  }, [frameIncident, ready, world]);
  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    if (ready) {
      instance.getSource<GeoJSONSource>('fleet')?.setData(fleetFeatures(world.units, selected, poses.current));
      instance.getSource<GeoJSONSource>('dispatchRoutes')?.setData({
        type: 'FeatureCollection',
        features: world.units.flatMap((unit) =>
          unit.status === 'en_route'
            ? [
                {
                  type: 'Feature' as const,
                  properties: {},
                  geometry: {
                    type: 'LineString' as const,
                    coordinates: unit.remainingRoute.map(mapCoordinate),
                  },
                },
              ]
            : [],
        ),
      });
    }
    const visible = new Set<string>();
    function place(id: string, position: Position, create: () => HTMLElement) {
      visible.add(id);
      let marker = markers.current.get(id);
      if (!marker) {
        marker = new Marker({ element: create(), subpixelPositioning: true })
          .setLngLat(mapCoordinate(position)).addTo(instance!);
        markers.current.set(id, marker);
      } else {
        marker.setLngLat(mapCoordinate(position));
      }
      return marker.getElement();
    }

    for (const call of world.incidents) {
      const location = call.knowledge.location;
      if (!location || call.closedAtMs !== undefined) continue;
      const tag = place(call.id, location.position, () => {
        const pin = document.createElement('span');
        pin.className = 'pin incident';
        const dot = document.createElement('span');
        dot.className = 'confirmed-location-pin';
        const label = document.createElement('b');
        label.textContent = location.label;
        const status = document.createElement('small');
        label.append(status);
        pin.append(dot, label);
        return pin;
      });
      tag.title = location.label + ' · ' + call.status.replaceAll('_', ' ');
      tag.dataset.status = call.status;
      const crews = world.units.filter(unit => unit.status !== 'available' && unit.incidentId === call.id);
      const arrived = crews.filter(unit => unit.status === 'on_scene').length;
      tag.querySelector('small')!.textContent = arrived ? 'Crews on scene' : crews.length ? 'Units responding' : 'Location confirmed';
    }
    for (const [id, marker] of markers.current) {
      if (visible.has(id)) continue;
      marker.remove();
      markers.current.delete(id);
    }
  }, [world, ready, selected, onSelect]);
  return (
    <section className="sector" aria-label="Sector map" data-ready={ready}>
      <div className="map" ref={container} />
      <strong className="sector-title">
        <span>⌖</span> Singapore
      </strong>
      <div className="map-zoom-steps" role="group" aria-label="Map zoom">
        {zoomLevels.map((level, i) => (
          <button key={level} aria-pressed={zoom === level}
            aria-label={'Map zoom ' + 2 ** i + '×'}
            onClick={() => map.current?.jumpTo({ zoom: level })}>{2 ** i}×</button>
        ))}
      </div>
      {error && (
        <p className="map-error" role="status">
          Map unavailable. Fleet and incident controls remain available.
        </p>
      )}
    </section>
  );
}
