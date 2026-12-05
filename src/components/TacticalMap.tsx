import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { SCENARIO_MAP, SCENARIOS } from '../../shared/scenarios';
import type { EmergencyService, FleetUnit, IncidentState } from '../../shared/types';

interface TacticalMapProps {
  incidents: Record<string, IncidentState>;
  units: Record<string, FleetUnit>;
  selectedIncidentId: string;
  focusNonce: number;
  onSelectIncident: (id: string) => void;
}

const SERVICE_COLOR: Record<EmergencyService, string> = {
  police: '#38bdf8',
  fire: '#fb923c',
  medical: '#34d399',
};

function unitSpritePath(unit: FleetUnit): string {
  if (unit.service === 'police') return '/art/police-side.webp';
  if (unit.service === 'medical') return '/art/ambulance-side.webp';
  return unit.id === 'F-01' ? '/art/red_rhino-side.webp' : '/art/fire-side.webp';
}

function incidentIconPath(category: string, confirmed: boolean): string {
  if (!confirmed) return '/art/incident-unknown.webp';
  if (category === 'fire') return '/art/incident-fire.webp';
  if (category === 'medical') return '/art/incident-medical.webp';
  return '/art/incident-traffic.webp';
}

export const TacticalMap: React.FC<TacticalMapProps> = ({
  incidents,
  units,
  selectedIncidentId,
  focusNonce,
  onSelectIncident,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [1.338, 103.845],
      zoom: 12,
      minZoom: 11,
      maxZoom: 17,
      zoomControl: false,
    });

    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap &copy; CARTO',
      subdomains: 'abcd',
      maxZoom: 19,
      className: 'tactical-map-tiles',
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  // Fly camera when user explicitly focuses or switches incident
  useEffect(() => {
    const map = mapRef.current;
    const scenario = SCENARIO_MAP[selectedIncidentId];
    if (!map || !scenario) return;
    map.flyTo([scenario.coords.lat, scenario.coords.lng], 13, {
      duration: 0.75,
    });
  }, [selectedIncidentId, focusNonce]);

  // Sync incidents, search rings, routes, and live moving vehicles
  useEffect(() => {
    const group = layerGroupRef.current;
    if (!group) return;
    group.clearLayers();

    // 1. Active dispatch route lines
    for (const unit of Object.values(units)) {
      if (unit.status !== 'en_route' || !unit.assignedIncidentId) continue;
      const target = SCENARIO_MAP[unit.assignedIncidentId];
      if (!target) continue;

      L.polyline(
        [
          [unit.coords.lat, unit.coords.lng],
          [target.coords.lat, target.coords.lng],
        ],
        {
          color: SERVICE_COLOR[unit.service],
          weight: 2.5,
          opacity: 0.85,
          dashArray: '6 6',
        },
      ).addTo(group);
    }

    // 2. Incident markers & unconfirmed search radius
    for (const scenario of SCENARIOS) {
      const inc = incidents[scenario.id];
      if (!inc) continue;
      const selected = scenario.id === selectedIncidentId;
      const isResolved = inc.status === 'resolved';

      if (!isResolved && !inc.locationConfirmed) {
        L.circle([scenario.coords.lat, scenario.coords.lng], {
          radius: 950,
          color: '#f59e0b',
          weight: 1.5,
          dashArray: '5 5',
          fillColor: '#f59e0b',
          fillOpacity: 0.1,
        }).addTo(group);
      }

      const ringColor = isResolved
        ? 'border-slate-500/60 bg-slate-900/80'
        : selected
          ? 'border-cyan-400 bg-slate-950/90 shadow-[0_0_20px_rgba(34,211,238,0.55)]'
          : inc.locationConfirmed
            ? 'border-red-500/80 bg-slate-950/85'
            : 'border-amber-400/80 bg-slate-950/85';

      const iconHtml = `
        <div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%);cursor:pointer;">
          <div class="relative flex h-11 w-11 items-center justify-center rounded-full border-2 ${ringColor}">
            ${
              !isResolved && selected
                ? '<span class="animate-pulse-ring absolute inset-0 rounded-full border-2 border-cyan-400"></span>'
                : ''
            }
            <img src="${incidentIconPath(scenario.category, inc.locationConfirmed)}" alt="" style="width:28px;height:28px;object-fit:contain;${
              isResolved ? 'opacity:0.45;filter:grayscale(1);' : ''
            }" />
          </div>
          <div style="margin-top:4px;white-space:nowrap;border-radius:6px;background:rgba(2,6,23,0.9);border:1px solid ${
            selected ? '#22d3ee' : '#334155'
          };padding:2px 6px;font-size:10px;font-weight:700;color:${
            isResolved ? '#94a3b8' : '#f8fafc'
          };letter-spacing:0.03em;">
            ${scenario.hotline} · ${scenario.district}${
              isResolved && inc.evaluation ? ` [${inc.evaluation.grade}]` : ''
            }
          </div>
        </div>
      `;

      const marker = L.marker([scenario.coords.lat, scenario.coords.lng], {
        icon: L.divIcon({
          html: iconHtml,
          className: '',
          iconSize: [0, 0],
        }),
        zIndexOffset: selected ? 500 : 200,
      }).addTo(group);

      marker.on('click', () => onSelectIncident(scenario.id));
    }

    // 3. Fleet units with side-profile sprites
    for (const unit of Object.values(units)) {
      const color = SERVICE_COLOR[unit.service];
      const statusTag =
        unit.status === 'en_route'
          ? `ETA ${Math.ceil(unit.etaSeconds)}s`
          : unit.status === 'on_scene'
            ? 'ON SCENE'
            : 'READY';

      const unitHtml = `
        <div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%);pointer-events:none;">
          <div style="display:flex;align-items:center;gap:4px;border-radius:8px;background:rgba(2,6,23,0.92);border:1.5px solid ${color};padding:2px 6px;box-shadow:0 4px 12px rgba(0,0,0,0.5);">
            <img src="${unitSpritePath(unit)}" alt="" style="height:22px;width:auto;object-fit:contain;" />
            <div style="line-height:1.1;">
              <div style="font-size:10px;font-weight:800;color:${color};white-space:nowrap;">${unit.id}</div>
              <div style="font-size:9px;font-weight:600;color:#cbd5e1;white-space:nowrap;">${statusTag}</div>
            </div>
          </div>
        </div>
      `;

      L.marker([unit.coords.lat, unit.coords.lng], {
        icon: L.divIcon({
          html: unitHtml,
          className: '',
          iconSize: [0, 0],
        }),
        zIndexOffset: unit.status === 'available' ? 100 : 400,
      }).addTo(group);
    }
  }, [incidents, units, selectedIncidentId, onSelectIncident]);

  return <div ref={containerRef} className="absolute inset-0 z-0 h-full w-full" />;
};
