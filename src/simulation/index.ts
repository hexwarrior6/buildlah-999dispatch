import { configure, copyFact, copyLocation, MAX_CLOCK_MS } from './config';
import { countCovered, onScene, release, routeDistances, unitView, type FleetUnit } from './dispatch';
import { createIncidentGenerator } from './incident-generator';
import { failure, success } from './result';
import { scoreIncident } from './scoring';
import { canChangeCall, isClosed, transition } from './state-machine';
import { SIMULATION_SPEEDS } from './types';
import type {
  CallerKnowledge, CallerSession, EngineOptions, Fact, IncidentAction, IncidentScenario,
  IncidentScore, IncidentView, Location, ResponseUnitType, Result, SessionScore,
  SimulationSpeed, UnitView, WorldSnapshot,
} from './types';

export type * from './types';
export { SIMULATION_SPEEDS } from './types';
export { defaultScoreWeights } from './scoring';

type Incident = Pick<IncidentView, 'id' | 'status' | 'call' | 'createdAtMs' | 'closedAtMs' | 'failureReason'> & {
  scenario: IncidentScenario;
  answered: boolean;
  knownFacts: Map<string, Fact>;
  location?: Location;
  dispatchCount: number;
  firstResponseAtMs?: number;
  workEndsAtMs?: number;
  score?: IncidentScore;
};

export interface OperatorSession {
  getIncident(id: string): Result<IncidentView>;
  listIncidents(): IncidentView[];
  updateIncident(id: string, action: IncidentAction): Result<IncidentView>;
  createDispatch(incidentId: string, unitId: string): Result<UnitView>;
  cancelDispatch(unitId: string, incidentId: string): Result<UnitView>;
  getAvailableUnits(type?: ResponseUnitType): UnitView[];
  advanceSimulation(deltaMs: number): Result<WorldSnapshot>;
  pause(): Result<WorldSnapshot>;
  resume(): Result<WorldSnapshot>;
  setSpeed(speed: SimulationSpeed): Result<WorldSnapshot>;
  finishShift(): Result<WorldSnapshot>;
  getWorldSnapshot(): WorldSnapshot;
  calculateIncidentScore(id: string): Result<IncidentScore>;
  calculateSessionScore(): SessionScore;
}

export interface EventEngine extends OperatorSession {
  readonly operator: OperatorSession;
  createIncident(scenarioId?: string): Result<IncidentView>;
  createCallerSession(id: string): Result<CallerSession>;
}

export function createEventEngine(options: EngineOptions = {}): EventEngine {
  const { scenarios, units: definitions, schedule, seed, shiftDurationMs, weights } = configure(options);
  const generateIncident = createIncidentGenerator(scenarios, seed);
  const units = new Map<string, FleetUnit>(definitions.map(unit => [unit.id, unit]));
  const incidents = new Map<string, Incident>();
  let scheduleIndex = 0;
  let timeMs = 0;
  let speed: SimulationSpeed = 1;
  let phase: WorldSnapshot['phase'] = 'running';
  let activeCall: Incident | undefined;

  function addIncident(scenarioId?: string) {
    const generated = generateIncident(scenarioId);
    if (!generated) return;
    const incident: Incident = {
      ...generated, status: 'incoming', call: 'queued', createdAtMs: timeMs,
      answered: false, knownFacts: new Map(), dispatchCount: 0,
    };
    incidents.set(incident.id, incident);
    return incident;
  }

  function receiveScheduledIncidents() {
    while (schedule[scheduleIndex]?.atMs === timeMs) {
      addIncident(schedule[scheduleIndex].scenarioId);
      scheduleIndex++;
    }
  }

  function incidentView(incident: Incident): IncidentView {
    const { id, status, call, createdAtMs, closedAtMs, failureReason, location, answered, scenario, knownFacts, workEndsAtMs } = incident;
    const deadlineAtMs = createdAtMs + scenario.truth.resolution.deadlineMs;
    const remainingMs = isClosed(status) ? 0 : Math.max(0, deadlineAtMs - timeMs);
    const workProgress =
      workEndsAtMs !== undefined && !isClosed(status)
        ? Math.min(1, Math.max(0, 1 - (workEndsAtMs - timeMs) / scenario.truth.resolution.workMs))
        : undefined;
    return {
      id,
      scenarioId: scenario.id,
      channel: scenario.channel,
      kind: scenario.truth.kind,
      priority: scenario.truth.priority,
      callerName: scenario.caller.name,
      callerPersonality: scenario.caller.personality,
      status,
      call,
      createdAtMs,
      deadlineAtMs,
      remainingMs,
      workProgress,
      essentialFactCount: scenario.essentialFactIds.length,
      closedAtMs,
      failureReason,
      knowledge: {
        opening: answered ? scenario.caller.opening : undefined,
        location: location && copyLocation(location),
        facts: Array.from(knownFacts.values(), copyFact),
      },
      availableQuestions: call === 'active'
        ? (scenario.questions ?? []).filter(({ factId }) => !knownFacts.has(factId))
          .map(({ factId, prompt }) => ({ factId, prompt }))
        : [],
    };
  }

  function listIncidents() {
    return Array.from(incidents.values(), incidentView);
  }

  function getWorldSnapshot(): WorldSnapshot {
    return { timeMs, speed, phase, incidents: listIncidents(), units: Array.from(units.values(), unit => unitView(unit, timeMs)) };
  }

  function deadline(incident: Incident) {
    return incident.createdAtMs + incident.scenario.truth.resolution.deadlineMs;
  }

  function assignedTo(incident: Incident) {
    return Array.from(units.values()).filter(unit => unit.assignment?.incidentId === incident.id);
  }

  function closeIncident(incident: Incident, assigned: FleetUnit[], reason?: IncidentView['failureReason']) {
    const resolved = reason === undefined;
    transition(incident, resolved ? 'resolved' : 'failed');
    incident.call = 'ended';
    if (activeCall === incident) activeCall = undefined;
    incident.closedAtMs = timeMs;
    incident.failureReason = reason;
    const { truth, essentialFactIds } = incident.scenario;
    incident.score = scoreIncident({
      incidentId: incident.id, resolved, answered: incident.answered,
      responseMs: incident.firstResponseAtMs === undefined ? undefined : incident.firstResponseAtMs - incident.createdAtMs,
      deadlineMs: truth.resolution.deadlineMs, requirements: truth.requiredResources,
      assignedTypes: assigned.map(unit => unit.type), dispatchCount: incident.dispatchCount,
      essentialFacts: essentialFactIds.length,
      knownEssentialFacts: essentialFactIds.filter(id => incident.knownFacts.has(id)).length,
    }, weights);
    for (const unit of assigned) release(unit, timeMs);
  }

  function updateResponse(incident: Incident, advanced: boolean) {
    const assigned = assignedTo(incident);
    const arrived = assigned.filter(unit => onScene(unit, timeMs));
    const { requiredResources, resolution, location } = incident.scenario.truth;
    const atIncident = arrived.filter(unit => {
      const destination = unit.assignment?.destination;
      return destination?.x === location.position.x && destination.y === location.position.y;
    });
    const needed = requiredResources.reduce((sum, item) => sum + item.count, 0);
    if (countCovered(requiredResources, atIncident.map(unit => unit.type)) === needed) {
      incident.firstResponseAtMs ??= timeMs;
      incident.workEndsAtMs ??= timeMs + resolution.workMs;
    } else {
      delete incident.workEndsAtMs;
    }

    if (incident.workEndsAtMs !== undefined && timeMs >= incident.workEndsAtMs) {
      closeIncident(incident, assigned);
    } else if (timeMs >= deadline(incident)) {
      closeIncident(incident, assigned, 'deadline');
    } else if (arrived.length > 0) {
      transition(incident, 'on_scene');
    } else if (assigned.length > 0 && (advanced || incident.status === 'on_scene')) {
      transition(incident, 'responding');
    } else if (assigned.length === 0 && (
      incident.status === 'dispatched' || incident.status === 'responding' || incident.status === 'on_scene'
    )) {
      transition(incident, 'information_gathering');
    }
  }

  function revealFact(incident: Incident, factId: string): Result<Fact> {
    if (phase !== 'running' || incident.call !== 'active') {
      return failure('invalid_state', 'Revealing a fact requires an active call during play.');
    }
    const fact = incident.scenario.caller.facts.find(item => item.id === factId);
    if (!fact) return failure('fact_unavailable', 'This fact is unavailable from the caller.');
    incident.knownFacts.set(fact.id, fact);
    if (incident.status === 'call_in_progress') transition(incident, 'information_gathering');
    const report = incident.scenario.caller.locationReport;
    if (report?.factId === fact.id) incident.location = report.location;
    return success(copyFact(fact));
  }

  function updateIncident(id: string, action: IncidentAction): Result<IncidentView> {
    const incident = incidents.get(id);
    if (!incident) return failure('unknown_incident', 'Unknown incident.');
    if (phase !== 'running' || isClosed(incident.status)) return failure('invalid_state', 'Incident is not open for actions.');
    if (action.type === 'reveal_fact') {
      const result = revealFact(incident, action.factId);
      return result.ok ? success(incidentView(incident)) : result;
    }
    if (!canChangeCall(incident.call, action.type)) return failure('invalid_state', 'Call cannot perform this action.');
    if (action.type === 'answer') {
      if (activeCall) {
        activeCall.call = 'held';
        if (activeCall.status === 'call_in_progress') transition(activeCall, 'information_gathering');
      }
      activeCall = incident;
      incident.call = 'active';
      incident.answered = true;
      if (incident.status === 'incoming') transition(incident, 'call_in_progress');
    } else {
      incident.call = action.type === 'hold' ? 'held' : 'ended';
      if (activeCall === incident) activeCall = undefined;
      if (incident.status === 'call_in_progress') transition(incident, 'information_gathering');
    }
    return success(incidentView(incident));
  }

  function createCallerSession(id: string): Result<CallerSession> {
    const incident = incidents.get(id);
    if (!incident) return failure('unknown_incident', 'Unknown incident.');
    return success({
      getKnowledge(): Result<CallerKnowledge> {
        if (phase !== 'running' || incident.call !== 'active') return failure('invalid_state', 'Caller is not active.');
        const { name, personality, opening, facts, locationReport } = incident.scenario.caller;
        return success({
          name, personality, opening, facts: facts.map(copyFact),
          locationReport: locationReport && { factId: locationReport.factId, location: copyLocation(locationReport.location) },
        });
      },
      revealFact: factId => revealFact(incident, factId),
    });
  }

  function createDispatch(incidentId: string, unitId: string): Result<UnitView> {
    const incident = incidents.get(incidentId);
    if (!incident) return failure('unknown_incident', 'Unknown incident.');
    if (phase !== 'running' || isClosed(incident.status)) return failure('invalid_state', 'Incident is not open for dispatch.');
    if (!incident.location) return failure('location_unknown', 'Confirm the incident location before dispatching.');
    const unit = units.get(unitId);
    if (!unit) return failure('unknown_unit', 'Unknown unit.');
    if (unit.assignment) return failure('unit_unavailable', 'Unit is already assigned.');
    const destination = incident.location.position;
    const route = options.route?.(unit.position, destination) ?? [unit.position, destination];
    const cumulative = routeDistances(route);
    const duration = Math.max(1, Math.ceil(cumulative[cumulative.length - 1] / unit.speed * 1000));
    if (!Number.isFinite(duration) || duration > MAX_CLOCK_MS) return failure('invalid_argument', 'Travel time exceeds the supported range.');
    unit.assignment = { incidentId, startedAtMs: timeMs, arrivesAtMs: timeMs + duration, destination, route, cumulative };
    incident.dispatchCount++;
    if (incident.status === 'information_gathering') transition(incident, 'dispatched');
    return success(unitView(unit, timeMs));
  }

  function cancelDispatch(unitId: string, incidentId: string): Result<UnitView> {
    const unit = units.get(unitId);
    if (!unit) return failure('unknown_unit', 'Unknown unit.');
    const incident = incidents.get(incidentId);
    if (!incident) return failure('unknown_incident', 'Unknown incident.');
    if (phase !== 'running' || unit.assignment?.incidentId !== incidentId) {
      return failure('invalid_state', 'Unit has no matching dispatch that can be canceled.');
    }
    release(unit, timeMs);
    updateResponse(incident, false);
    return success(unitView(unit, timeMs));
  }

  function finish() {
    for (const incident of incidents.values()) {
      if (!isClosed(incident.status)) closeIncident(incident, assignedTo(incident), 'shift_ended');
    }
    phase = 'finished';
  }

  function advanceSimulation(deltaMs: number): Result<WorldSnapshot> {
    if (!Number.isSafeInteger(deltaMs) || deltaMs < 0 || deltaMs > MAX_CLOCK_MS) {
      return failure('invalid_argument', 'Delta must be a nonnegative integer within the clock range.');
    }
    if (phase !== 'running') return success(getWorldSnapshot());
    const target = Math.min(timeMs + deltaMs * speed, shiftDurationMs ?? Infinity);
    if (target > MAX_CLOCK_MS) return failure('invalid_argument', 'Target time exceeds the supported range.');

    // Process every boundary crossed by the tick so large ticks and small ticks agree.
    while (timeMs < target) {
      let next = Math.min(target, schedule[scheduleIndex]?.atMs ?? Infinity);
      for (const unit of units.values()) {
        if (unit.assignment && unit.assignment.arrivesAtMs > timeMs) next = Math.min(next, unit.assignment.arrivesAtMs);
      }
      for (const incident of incidents.values()) {
        if (!isClosed(incident.status)) next = Math.min(next, deadline(incident), incident.workEndsAtMs ?? Infinity);
      }
      timeMs = next;
      for (const incident of incidents.values()) if (!isClosed(incident.status)) updateResponse(incident, true);
      if (timeMs === shiftDurationMs) finish();
      else receiveScheduledIncidents();
    }
    return success(getWorldSnapshot());
  }

  function calculateSessionScore(): SessionScore {
    const all = Array.from(incidents.values());
    const incidentScores = all.flatMap(incident => incident.score ? [structuredClone(incident.score)] : []);
    return {
      total: incidentScores.length === 0 ? 0 : incidentScores.reduce((sum, score) => sum + score.total, 0) / incidentScores.length,
      incidentScores,
      resolved: all.filter(incident => incident.status === 'resolved').length,
      failed: all.filter(incident => incident.status === 'failed').length,
      pending: all.length - incidentScores.length,
      unhandled: all.filter(incident => isClosed(incident.status) && !incident.answered).length,
    };
  }

  receiveScheduledIncidents();

  const operator: OperatorSession = {
    getIncident(id) {
      const incident = incidents.get(id);
      return incident ? success(incidentView(incident)) : failure('unknown_incident', 'Unknown incident.');
    },
    listIncidents, updateIncident, createDispatch, cancelDispatch,
    getAvailableUnits(type) {
      return Array.from(units.values())
        .filter(unit => !unit.assignment && (type === undefined || type === unit.type))
        .map(unit => unitView(unit, timeMs));
    },
    getWorldSnapshot, advanceSimulation,
    pause() {
      if (phase === 'finished') return failure('invalid_state', 'Shift has finished.');
      phase = 'paused';
      return success(getWorldSnapshot());
    },
    resume() {
      if (phase === 'finished') return failure('invalid_state', 'Shift has finished.');
      phase = 'running';
      return success(getWorldSnapshot());
    },
    setSpeed(value) {
      if (phase === 'finished') return failure('invalid_state', 'Shift has finished.');
      if (!SIMULATION_SPEEDS.includes(value)) return failure('invalid_argument', 'Unsupported simulation speed.');
      speed = value;
      return success(getWorldSnapshot());
    },
    finishShift() {
      if (phase !== 'finished') finish();
      return success(getWorldSnapshot());
    },
    calculateIncidentScore(id) {
      const incident = incidents.get(id);
      if (!incident) return failure('unknown_incident', 'Unknown incident.');
      return incident.score ? success(structuredClone(incident.score)) : failure('score_pending', 'Incident score is available after closure.');
    },
    calculateSessionScore,
  };

  return {
    ...operator,
    operator,
    createIncident(scenarioId) {
      if (phase !== 'running') return failure('invalid_state', 'Incidents can only be created during play.');
      const incident = addIncident(scenarioId);
      return incident ? success(incidentView(incident)) : failure('unknown_scenario', 'Scenario unavailable.');
    },
    createCallerSession,
  };
}
