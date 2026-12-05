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
import type { IncidentKind, Position, WorldSnapshot } from '../simulation';
import {
  fleetFeatures,
  fleetLayers,
  loadFleetSprites,
  type VehiclePose,
} from './fleetLayer';
import { mapCoordinate } from './projection';

setWorkerUrl(workerUrl);

const MAX_ZOOM = 13.8;
const ZOOM_OFFSETS = [
  { label: '1×', delta: 0 },
  { label: '1.5×', delta: 0.7 },
  { label: '2.5×', delta: 1.6 },
  { label: '4×', delta: 2.6 },
] as const;

const KIND_ART: Record<IncidentKind, string> = {
  fire: '/art/incident-fire.webp',
  medical: '/art/incident-medical.webp',
  traffic_accident: '/art/incident-traffic.webp',
  crime: '/art/incident-crime.webp',
  rescue: '/art/incident-rescue.webp',
  public_safety: '/art/incident-public-safety.webp',
};

function departmentFor(type: string) {
  if (type === 'ambulance') return 'ambulance';
  if (type === 'fire' || type === 'red_rhino' || type === 'rescue') return 'fire';
  return 'police';
}

function routeColorForUnit(type: string) {
  if (type === 'ambulance') return '#28e6a0';
  if (type === 'fire' || type === 'red_rhino' || type === 'rescue') return '#ff5263';
  return '#48cbff';
}

function formatCountdown(ms: number) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${String(sec).padStart(2, '0')}`;
}

const baseStyle: StyleSpecification = {
  version: 8,
  sources: {
    singapore: {
      type: 'geojson',
      data: '/maps/singapore.geojson',
      attribution:
        '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
    },
    fleet: {
      type: 'geojson',
      maxzoom: 17,
      data: { type: 'FeatureCollection', features: [] },
    },
    dispatchRoutes: {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    },
  },
  layers: [
    {
      id: 'land',
      type: 'background',
      paint: { 'background-color': '#071728' },
    },
    {
      id: 'water',
      type: 'fill',
      source: 'singapore',
      filter: ['==', 'kind', 'water'],
      paint: { 'fill-color': '#030b15' },
    },
    {
      id: 'parks',
      type: 'fill',
      source: 'singapore',
      filter: ['==', 'kind', 'park'],
      paint: { 'fill-color': '#0a2733' },
    },
    {
      id: 'expressway-glow',
      type: 'line',
      source: 'singapore',
      filter: ['==', 'kind', 'expressway'],
      paint: {
        'line-color': '#3da5db',
        'line-width': 6,
        'line-opacity': 0.14,
        'line-blur': 3,
      },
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
          '#4aa6db',
          'arterial',
          '#235a80',
          'connector',
          '#194263',
          '#12314c',
        ],
        'line-width': [
          'match',
          ['get', 'kind'],
          'expressway',
          2.0,
          'arterial',
          1.25,
          0.75,
        ],
      },
    },
    {
      id: 'route-glow',
      type: 'line',
      source: 'dispatchRoutes',
      paint: {
        'line-color': ['coalesce', ['get', 'color'], '#38d2ff'],
        'line-width': 11,
        'line-opacity': 0.34,
        'line-blur': 5,
      },
    },
    {
      id: 'routes',
      type: 'line',
      source: 'dispatchRoutes',
      paint: {
        'line-color': ['coalesce', ['get', 'color'], '#d8fbff'],
        'line-width': 2.6,
        'line-opacity': 0.96,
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
        'text-size': 10.5,
        'text-letter-spacing': 0.16,
        'text-padding': 12,
      },
      paint: {
        'text-color': '#7fa8c4',
        'text-halo-color': '#030d18',
        'text-halo-width': 2,
      },
    },
    ...fleetLayers,
  ],
};

function overlayPadding(mapElement: HTMLDivElement | null) {
  if (!mapElement || mapElement.clientWidth <= 900) return 32;
  return {
    left: 280,
    right: 260,
    top: 72,
    bottom: 84,
  };
}

export default function SectorMap({
  world,
  selected,
  selectedIncident,
  onSelect,
  onSelectIncident,
  focusTarget,
  unitBubbles,
}: {
  world: WorldSnapshot;
  selected: string;
  selectedIncident?: string;
  onSelect: (id: string) => void;
  onSelectIncident?: (id: string) => void;
  focusTarget?: { position: Position; key: number } | null;
  unitBubbles?: Record<string, string>;
  frameIncident?: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<Map | null>(null);
  const markers = useRef(new globalThis.Map<string, Marker>());
  const hqMarkers = useRef<Marker[]>([]);
  const bubbleMarkers = useRef(new globalThis.Map<string, Marker>());
  const poses = useRef(new globalThis.Map<string, VehiclePose>());
  const popup = useRef<Popup | null>(null);
  const fleetTypes = useRef([...new Set(world.units.map((unit) => unit.type))]);
  const initialBases = useRef(
    Array.from(
      world.units.reduce((acc, u) => {
        const existing = acc.get(u.base);
        if (existing) {
          existing.count += 1;
        } else {
          acc.set(u.base, {
            base: u.base,
            dept: departmentFor(u.type),
            position: u.position,
            unitId: u.id,
            count: 1,
          });
        }
        return acc;
      }, new globalThis.Map<string, { base: string; dept: string; position: Position; unitId: string; count: number }>()).values(),
    ),
  );
  const selectUnit = useRef(onSelect);
  const selectIncidentRef = useRef(onSelectIncident);

  useEffect(() => {
    selectUnit.current = onSelect;
  }, [onSelect]);
  useEffect(() => {
    selectIncidentRef.current = onSelectIncident;
  }, [onSelectIncident]);

  const [baseZoom, setBaseZoom] = useState<number>(10.6);
  const [zoom, setZoom] = useState<number>(10.6);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!container.current) return;
    let disposed = false;
    try {
      map.current = new Map({
        container: container.current,
        style: baseStyle,
        minZoom: 10.2,
        maxZoom: MAX_ZOOM,
        maxBounds: [
          [103.56, 1.18],
          [104.09, 1.49],
        ],
        scrollZoom: true,
        doubleClickZoom: true,
        touchZoomRotate: true,
        touchPitch: false,
        pitchWithRotate: false,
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
      // Lock minZoom strictly to the 1x fitted Singapore island zoom!
      const fittedZoom = Math.max(10.3, Number(instance.getZoom().toFixed(2)));
      instance.setMinZoom(fittedZoom);
      setBaseZoom(fittedZoom);
      setZoom(fittedZoom);

      const syncZoom = () => setZoom(instance.getZoom());
      instance.on('zoom', syncZoom);

      instance.addControl(new ScaleControl({ unit: 'metric' }), 'bottom-left');
      instance.addControl(
        new NavigationControl({ showCompass: true, showZoom: false }),
        'bottom-right',
      );

      // Render HQ Station Markers cleanly on the map (icon-first emblem)
      for (const hq of initialBases.current) {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = `hq-marker dept-${hq.dept}`;
        el.title = `HQ · ${hq.base} (${hq.count} units)`;
        const shortZone = hq.base.split(' ')[0].toUpperCase();
        el.innerHTML = `
          <span class="hq-emblem"><img src="/art/${hq.dept}-station-badge.webp" alt="" /></span>
          <span class="hq-code">${shortZone} HQ · ${hq.count}</span>
        `;
        el.onclick = (e) => {
          e.stopPropagation();
          selectUnit.current(hq.unitId);
          instance.flyTo({
            center: mapCoordinate(hq.position),
            zoom: Math.min(MAX_ZOOM, Math.max(instance.getZoom(), fittedZoom + 1.4)),
            duration: 480,
          });
        };
        const m = new Marker({
          element: el,
          anchor: 'center',
          subpixelPositioning: true,
        })
          .setLngLat(mapCoordinate(hq.position))
          .addTo(instance);
        hqMarkers.current.push(m);
      }

      instance.once('load', async () => {
        try {
          await loadFleetSprites(instance, fleetTypes.current, () => disposed);
          if (!disposed) setReady(true);
        } catch {
          if (!disposed) setError(true);
        }
      });

      const hitLayers = ['fleet-bodies'];
      instance.on('mouseenter', hitLayers, () => {
        instance.getCanvas().style.cursor = 'pointer';
      });
      instance.on('mouseleave', hitLayers, () => {
        instance.getCanvas().style.cursor = '';
      });
      instance.on('click', hitLayers, (event) => {
        const feature = event.features?.[0];
        if (!feature || feature.geometry.type !== 'Point') return;
        const ids = String(feature.properties.ids).split(' ');
        popup.current?.remove();
        if (ids.length === 1) {
          selectUnit.current(ids[0]);
          return;
        }
        const list = document.createElement('div');
        list.className = 'station-crews';
        for (const id of ids) {
          const button = document.createElement('button');
          button.textContent = id;
          button.setAttribute('aria-label', 'Select ' + id);
          button.onclick = () => {
            selectUnit.current(id);
            popup.current?.remove();
          };
          list.append(button);
        }
        popup.current = new Popup({ closeButton: false, offset: 8 })
          .setLngLat(feature.geometry.coordinates as [number, number])
          .setDOMContent(list)
          .addTo(instance);
      });
      instance.on('error', () => setError(true));
    } catch {
      setError(true);
    }

    return () => {
      markers.current.forEach((marker) => marker.remove());
      markers.current.clear();
      hqMarkers.current.forEach((marker) => marker.remove());
      hqMarkers.current = [];
      bubbleMarkers.current.forEach((marker) => marker.remove());
      bubbleMarkers.current.clear();
      disposed = true;
      popup.current?.remove();
      poses.current.clear();
      map.current?.remove();
      map.current = null;
    };
  }, []);

  // Smooth flyTo when user selects an incident, unit, or confirms a location
  useEffect(() => {
    const instance = map.current;
    if (!instance || !ready || !focusTarget) return;
    instance.flyTo({
      center: mapCoordinate(focusTarget.position),
      zoom: Math.min(MAX_ZOOM, Math.max(instance.getZoom(), baseZoom + 1.3)),
      duration: 500,
      essential: true,
    });
  }, [focusTarget, ready, baseZoom]);

  // Update fleet, routes, incident beacons, and radio speech bubbles
  useEffect(() => {
    const instance = map.current;
    if (!instance) return;

    if (ready) {
      instance
        .getSource<GeoJSONSource>('fleet')
        ?.setData(
          fleetFeatures(world.units, selected, poses.current, world.timeMs),
        );
      instance.getSource<GeoJSONSource>('dispatchRoutes')?.setData({
        type: 'FeatureCollection',
        features: world.units.flatMap((unit) =>
          unit.status === 'en_route'
            ? [
                {
                  type: 'Feature' as const,
                  properties: { color: routeColorForUnit(unit.type) },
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
    function place(
      id: string,
      position: Position,
      create: () => HTMLElement,
    ) {
      visible.add(id);
      let marker = markers.current.get(id);
      if (!marker) {
        marker = new Marker({ element: create(), subpixelPositioning: true })
          .setLngLat(mapCoordinate(position))
          .addTo(instance!);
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
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'pin incident-beacon';
        btn.innerHTML = `
          <span class="beacon-star" aria-hidden="true"></span>
          <span class="beacon-hex"><img src="${KIND_ART[call.kind]}" alt="" /></span>
          <span class="beacon-card">
            <b class="beacon-title"></b>
            <span class="beacon-meta">
              <small class="beacon-state"></small>
              <em class="beacon-timer"></em>
            </span>
            <span class="beacon-progress"><span></span></span>
          </span>
        `;
        btn.onclick = (e) => {
          e.stopPropagation();
          selectIncidentRef.current?.(call.id);
        };
        return btn;
      });

      const isSelected = call.id === selectedIncident;
      const urgent = call.remainingMs > 0 && call.remainingMs <= 40000;
      tag.dataset.kind = call.kind;
      tag.dataset.status = call.status;
      tag.dataset.selected = String(isSelected);
      tag.dataset.urgent = String(urgent);
      tag.title = `${location.label} · ${call.status.replaceAll('_', ' ')}`;

      const crews = world.units.filter(
        (unit) => unit.status !== 'available' && unit.incidentId === call.id,
      );
      const arrived = crews.filter((unit) => unit.status === 'on_scene').length;
      const stateText = arrived
        ? `On scene (${arrived})`
        : crews.length
          ? `En route (${crews.length})`
          : 'Needs dispatch';

      tag.querySelector('.beacon-title')!.textContent = location.label;
      tag.querySelector('.beacon-state')!.textContent = stateText;
      tag.querySelector('.beacon-timer')!.textContent = formatCountdown(
        call.remainingMs,
      );

      const bar = tag.querySelector<HTMLElement>('.beacon-progress');
      const fill = tag.querySelector<HTMLElement>('.beacon-progress > span');
      if (bar && fill) {
        if (call.workProgress !== undefined) {
          bar.hidden = false;
          fill.style.width = `${Math.round(call.workProgress * 100)}%`;
        } else {
          bar.hidden = true;
        }
      }
    }

    for (const [id, marker] of markers.current) {
      if (visible.has(id)) continue;
      marker.remove();
      markers.current.delete(id);
    }

    // Floating radio speech bubbles near units
    const visibleBubbles = new Set<string>();
    if (unitBubbles) {
      for (const unit of world.units) {
        const text = unitBubbles[unit.id];
        if (!text) continue;
        visibleBubbles.add(unit.id);
        let marker = bubbleMarkers.current.get(unit.id);
        if (!marker) {
          const el = document.createElement('div');
          el.className = 'unit-radio-bubble';
          marker = new Marker({
            element: el,
            anchor: 'bottom',
            offset: [0, -24],
            subpixelPositioning: true,
          })
            .setLngLat(mapCoordinate(unit.position))
            .addTo(instance);
          bubbleMarkers.current.set(unit.id, marker);
        } else {
          marker.setLngLat(mapCoordinate(unit.position));
        }
        marker.getElement().textContent = text;
      }
    }
    for (const [id, marker] of bubbleMarkers.current) {
      if (visibleBubbles.has(id)) continue;
      marker.remove();
      bubbleMarkers.current.delete(id);
    }
  }, [world, ready, selected, selectedIncident, unitBubbles]);

  const zoomSteps = ZOOM_OFFSETS.map((item) => ({
    label: item.label,
    zoom: Math.min(MAX_ZOOM, baseZoom + item.delta),
  }));

  const activeZoomIndex = zoomSteps.reduce(
    (best, item, idx) =>
      Math.abs(item.zoom - zoom) < Math.abs(zoomSteps[best].zoom - zoom)
        ? idx
        : best,
    0,
  );

  return (
    <section className="sector" aria-label="Sector map" data-ready={ready}>
      <div className="map" ref={container} />
      <div className="map-vignette" aria-hidden="true" />
      <div className="map-zoom-steps" role="group" aria-label="Map zoom">
        {zoomSteps.map((item, i) => (
          <button
            key={item.label}
            type="button"
            aria-pressed={activeZoomIndex === i}
            aria-label={'Map zoom ' + item.label}
            onClick={() =>
              map.current?.easeTo({ zoom: item.zoom, duration: 280 })
            }
          >
            {item.label}
          </button>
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
