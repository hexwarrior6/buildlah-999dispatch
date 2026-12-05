import { INITIAL_UNITS, SCENARIO_MAP, SCENARIOS } from './scenarios.js';
import type {
  Coordinates,
  DiscoveredFact,
  EmergencyService,
  EngineActionResult,
  FactId,
  FleetUnit,
  GameState,
  IncidentCategory,
  IncidentEvaluation,
  IncidentState,
  SeverityLevel,
} from './types.js';

const ON_SCENE_RESOLUTION_SECONDS = 5;

export function distanceBetweenKm(a: Coordinates, b: Coordinates): number {
  const dLat = (a.lat - b.lat) * 111;
  const dLng = (a.lng - b.lng) * 111;
  return Math.hypot(dLat, dLng);
}

export function estimateTravelSeconds(from: Coordinates, to: Coordinates): number {
  const km = distanceBetweenKm(from, to);
  return Math.max(6, Math.min(20, Math.round(km * 1.1 + 5)));
}

export function createInitialState(): GameState {
  const incidents: Record<string, IncidentState> = {};
  for (const scenario of SCENARIOS) {
    incidents[scenario.id] = {
      scenarioId: scenario.id,
      status: 'ringing',
      locationConfirmed: false,
      discoveredFacts: {},
      operatorCategory: null,
      operatorSeverity: null,
      dispatchedUnitIds: [],
      answeredAt: null,
      resolvedAt: null,
      onSceneProgress: 0,
      evaluation: null,
    };
  }

  const units: Record<string, FleetUnit> = {};
  for (const unit of INITIAL_UNITS) {
    units[unit.id] = {
      ...unit,
      homeCoords: { ...unit.homeCoords },
      coords: { ...unit.coords },
    };
  }

  return {
    elapsedSeconds: 0,
    selectedIncidentId: SCENARIOS[0].id,
    incidents,
    units,
    transcript: [],
    shiftEnded: false,
  };
}

export function selectIncident(state: GameState, incidentId: string): EngineActionResult {
  if (!state.incidents[incidentId]) {
    return { state, ok: false, error: `Unknown incident: ${incidentId}` };
  }
  return {
    ok: true,
    state: {
      ...state,
      selectedIncidentId: incidentId,
    },
  };
}

export function answerCall(state: GameState, incidentId: string): EngineActionResult {
  const target = state.incidents[incidentId];
  if (!target) {
    return { state, ok: false, error: `Unknown incident: ${incidentId}` };
  }
  if (target.status === 'resolved') {
    return { state, ok: false, error: 'Incident is already resolved.' };
  }

  const nextIncidents: Record<string, IncidentState> = {};
  for (const [id, inc] of Object.entries(state.incidents)) {
    if (id === incidentId) {
      nextIncidents[id] = {
        ...inc,
        status: 'active',
        answeredAt: inc.answeredAt ?? state.elapsedSeconds,
      };
    } else if (inc.status === 'active') {
      nextIncidents[id] = {
        ...inc,
        status: 'on_hold',
      };
    } else {
      nextIncidents[id] = inc;
    }
  }

  return {
    ok: true,
    state: {
      ...state,
      selectedIncidentId: incidentId,
      incidents: nextIncidents,
    },
  };
}

export function holdCall(state: GameState, incidentId: string): EngineActionResult {
  const target = state.incidents[incidentId];
  if (!target) {
    return { state, ok: false, error: `Unknown incident: ${incidentId}` };
  }
  if (target.status !== 'active') {
    return { state, ok: false, error: 'Only an active call can be placed on hold.' };
  }

  return {
    ok: true,
    state: {
      ...state,
      incidents: {
        ...state.incidents,
        [incidentId]: {
          ...target,
          status: 'on_hold',
        },
      },
    },
  };
}

export function recordFact(
  state: GameState,
  incidentId: string,
  factId: FactId,
  detail?: string,
  source: DiscoveredFact['source'] = 'gemini_tool',
): EngineActionResult {
  const incident = state.incidents[incidentId];
  const scenario = SCENARIO_MAP[incidentId];
  if (!incident || !scenario) {
    return { state, ok: false, error: `Unknown incident: ${incidentId}` };
  }

  const factDef = scenario.facts.find((f) => f.id === factId);
  if (!factDef) {
    return { state, ok: false, error: `Invalid fact ID "${factId}" for ${incidentId}.` };
  }

  const existing = incident.discoveredFacts[factId];
  const cleanedDetail = detail?.trim() || factDef.groundTruth;
  const nextFact: DiscoveredFact = existing
    ? {
        ...existing,
        detail: cleanedDetail.length > existing.detail.length ? cleanedDetail : existing.detail,
      }
    : {
        id: factId,
        detail: cleanedDetail,
        discoveredAt: state.elapsedSeconds,
        source,
      };

  const nextIncident: IncidentState = {
    ...incident,
    locationConfirmed: incident.locationConfirmed || factId === 'location',
    discoveredFacts: {
      ...incident.discoveredFacts,
      [factId]: nextFact,
    },
  };

  return {
    ok: true,
    state: {
      ...state,
      incidents: {
        ...state.incidents,
        [incidentId]: nextIncident,
      },
    },
  };
}

export function setAssessment(
  state: GameState,
  incidentId: string,
  category: IncidentCategory | null,
  severity: SeverityLevel | null,
): EngineActionResult {
  const incident = state.incidents[incidentId];
  if (!incident) {
    return { state, ok: false, error: `Unknown incident: ${incidentId}` };
  }
  return {
    ok: true,
    state: {
      ...state,
      incidents: {
        ...state.incidents,
        [incidentId]: {
          ...incident,
          operatorCategory: category ?? incident.operatorCategory,
          operatorSeverity: severity ?? incident.operatorSeverity,
        },
      },
    },
  };
}

export function dispatchUnit(
  state: GameState,
  incidentId: string,
  unitId: string,
): EngineActionResult {
  const incident = state.incidents[incidentId];
  const scenario = SCENARIO_MAP[incidentId];
  const unit = state.units[unitId];

  if (!incident || !scenario) {
    return { state, ok: false, error: `Unknown incident: ${incidentId}` };
  }
  if (!unit) {
    return { state, ok: false, error: `Unknown unit: ${unitId}` };
  }
  if (incident.status === 'resolved') {
    return { state, ok: false, error: 'Cannot dispatch to a resolved incident.' };
  }
  if (!incident.locationConfirmed) {
    return {
      state,
      ok: false,
      error: 'Confirm the incident location with the caller before dispatching units.',
    };
  }
  if (unit.status !== 'available') {
    return {
      state,
      ok: false,
      error: `Unit ${unit.id} (${unit.callsign}) is currently ${unit.status.replace('_', ' ')}.`,
    };
  }

  const etaSeconds = estimateTravelSeconds(unit.coords, scenario.coords);

  const nextUnit: FleetUnit = {
    ...unit,
    status: 'en_route',
    assignedIncidentId: incidentId,
    etaSeconds,
    totalTravelSeconds: etaSeconds,
  };

  const nextIncident: IncidentState = {
    ...incident,
    dispatchedUnitIds: [...incident.dispatchedUnitIds, unitId],
  };

  return {
    ok: true,
    state: {
      ...state,
      units: {
        ...state.units,
        [unitId]: nextUnit,
      },
      incidents: {
        ...state.incidents,
        [incidentId]: nextIncident,
      },
    },
  };
}

export function evaluateIncident(
  incident: IncidentState,
  units: Record<string, FleetUnit>,
): IncidentEvaluation {
  const scenario = SCENARIO_MAP[incident.scenarioId];
  const feedback: string[] = [];

  // 1. Location verification (25 pts)
  const locationPts = incident.locationConfirmed ? 25 : 0;
  if (incident.locationConfirmed) {
    feedback.push('Verified exact incident location before dispatch.');
  } else {
    feedback.push('Location was never confirmed with the caller.');
  }

  // 2. Fact gathering (25 pts)
  const factsFound = Object.keys(incident.discoveredFacts).length;
  const factsTotal = scenario.facts.length;
  const factPts = Math.round((factsFound / factsTotal) * 25);
  if (factsFound === factsTotal) {
    feedback.push(`Gathered all ${factsTotal}/${factsTotal} critical caller facts.`);
  } else {
    feedback.push(`Gathered ${factsFound}/${factsTotal} key facts — ask about injuries and hazards.`);
  }

  // 3. Service dispatch accuracy (35 pts)
  const dispatchedServices = new Set<EmergencyService>(
    incident.dispatchedUnitIds
      .map((id) => units[id]?.service)
      .filter((s): s is EmergencyService => Boolean(s)),
  );
  const requiredSet = new Set<EmergencyService>(scenario.requiredServices);

  const missingServices = scenario.requiredServices.filter((s) => !dispatchedServices.has(s));
  const extraServices = [...dispatchedServices].filter((s) => !requiredSet.has(s));

  const matchedCount = scenario.requiredServices.length - missingServices.length;
  let dispatchPts = Math.round((matchedCount / scenario.requiredServices.length) * 35);
  dispatchPts = Math.max(0, dispatchPts - extraServices.length * 6);

  if (missingServices.length === 0 && extraServices.length === 0) {
    feedback.push(`Optimal unit mix dispatched (${scenario.requiredServices.join(', ')}).`);
  } else {
    if (missingServices.length > 0) {
      feedback.push(`Missing required service(s): ${missingServices.join(', ')}.`);
    }
    if (extraServices.length > 0) {
      feedback.push(`Over-dispatched unnecessary service(s): ${extraServices.join(', ')}.`);
    }
  }

  // 4. Assessment accuracy & speed (15 pts)
  let assessmentPts = 0;
  if (incident.operatorCategory === scenario.category) {
    assessmentPts += 8;
  } else if (incident.operatorCategory !== null) {
    feedback.push(`Incident category was ${scenario.category}, tagged as ${incident.operatorCategory}.`);
  } else {
    feedback.push(`Tip: Tag the incident type (${scenario.category}) during triage.`);
  }

  if (incident.operatorSeverity === scenario.severity) {
    assessmentPts += 7;
  } else if (incident.operatorSeverity !== null) {
    assessmentPts += 3;
  }

  const score = Math.max(0, Math.min(100, locationPts + factPts + dispatchPts + assessmentPts));
  const grade: IncidentEvaluation['grade'] =
    score >= 92 ? 'S' : score >= 80 ? 'A' : score >= 65 ? 'B' : score >= 50 ? 'C' : 'D';

  return {
    score,
    grade,
    missingServices,
    extraServices,
    factsFound,
    factsTotal,
    feedback,
  };
}

export function resolveIncident(state: GameState, incidentId: string): EngineActionResult {
  const incident = state.incidents[incidentId];
  if (!incident) {
    return { state, ok: false, error: `Unknown incident: ${incidentId}` };
  }
  if (incident.status === 'resolved') {
    return { state, ok: false, error: 'Incident already resolved.' };
  }

  const evaluation = evaluateIncident(incident, state.units);

  // Release all units assigned to this incident back to available at their stations
  const nextUnits: Record<string, FleetUnit> = { ...state.units };
  for (const unitId of incident.dispatchedUnitIds) {
    const unit = nextUnits[unitId];
    if (unit && unit.assignedIncidentId === incidentId) {
      nextUnits[unitId] = {
        ...unit,
        status: 'available',
        assignedIncidentId: null,
        etaSeconds: 0,
        totalTravelSeconds: 0,
        coords: { ...unit.homeCoords },
      };
    }
  }

  const nextIncidents: Record<string, IncidentState> = {
    ...state.incidents,
    [incidentId]: {
      ...incident,
      status: 'resolved',
      resolvedAt: state.elapsedSeconds,
      onSceneProgress: 1,
      evaluation,
    },
  };

  const allResolved = Object.values(nextIncidents).every((inc) => inc.status === 'resolved');

  return {
    ok: true,
    state: {
      ...state,
      incidents: nextIncidents,
      units: nextUnits,
      shiftEnded: state.shiftEnded || allResolved,
    },
  };
}

export function tickSimulation(state: GameState, deltaSeconds: number): GameState {
  if (deltaSeconds <= 0 || state.shiftEnded) return state;

  const nextElapsed = state.elapsedSeconds + deltaSeconds;
  const nextUnits: Record<string, FleetUnit> = {};

  for (const [id, unit] of Object.entries(state.units)) {
    if (unit.status !== 'en_route' || !unit.assignedIncidentId) {
      nextUnits[id] = unit;
      continue;
    }

    const scenario = SCENARIO_MAP[unit.assignedIncidentId];
    const remaining = Math.max(0, unit.etaSeconds - deltaSeconds);
    const ratio =
      unit.totalTravelSeconds > 0
        ? Math.min(1, (unit.totalTravelSeconds - remaining) / unit.totalTravelSeconds)
        : 1;

    const nextCoords: Coordinates = {
      lat: unit.homeCoords.lat + (scenario.coords.lat - unit.homeCoords.lat) * ratio,
      lng: unit.homeCoords.lng + (scenario.coords.lng - unit.homeCoords.lng) * ratio,
    };

    nextUnits[id] = {
      ...unit,
      etaSeconds: remaining,
      coords: nextCoords,
      status: remaining <= 0 ? 'on_scene' : 'en_route',
    };
  }

  let nextState: GameState = {
    ...state,
    elapsedSeconds: nextElapsed,
    units: nextUnits,
  };

  // Auto-resolve incidents once all required services are on scene for ON_SCENE_RESOLUTION_SECONDS
  for (const [incidentId, incident] of Object.entries(nextState.incidents)) {
    if (incident.status === 'resolved' || incident.dispatchedUnitIds.length === 0) continue;

    const scenario = SCENARIO_MAP[incidentId];
    const onSceneServices = new Set<EmergencyService>(
      incident.dispatchedUnitIds
        .map((uid) => nextState.units[uid])
        .filter((u) => u && u.status === 'on_scene')
        .map((u) => u.service),
    );

    const hasAllRequiredOnScene = scenario.requiredServices.every((svc) =>
      onSceneServices.has(svc),
    );

    if (hasAllRequiredOnScene) {
      const nextProgress = Math.min(
        1,
        incident.onSceneProgress + deltaSeconds / ON_SCENE_RESOLUTION_SECONDS,
      );
      if (nextProgress >= 1) {
        nextState = resolveIncident(nextState, incidentId).state;
      } else {
        nextState = {
          ...nextState,
          incidents: {
            ...nextState.incidents,
            [incidentId]: {
              ...incident,
              onSceneProgress: nextProgress,
            },
          },
        };
      }
    }
  }

  return nextState;
}

export function endShift(state: GameState): GameState {
  let nextState = state;
  for (const [id, incident] of Object.entries(state.incidents)) {
    if (incident.status !== 'resolved') {
      nextState = resolveIncident(nextState, id).state;
    }
  }
  return {
    ...nextState,
    shiftEnded: true,
  };
}
