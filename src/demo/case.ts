import type { IncidentView, UnitView } from '../simulation';
import type { Shift } from '../session/shift';
import lines from './lines.json';

export type Line = keyof typeof lines;
export type Channel = 'caller' | 'crew';
const crewIds = ['F-06', 'M-03'];
export function nextCallHint(
  call: IncidentView,
  channel: Channel,
  fleet: readonly UnitView[],
): string {
  const assigned = fleet
    .filter((unit) => crewIds.includes(unit.id))
    .filter((unit) => unit.status !== 'available');
  if (
    assigned.length === crewIds.length &&
    assigned.every((unit) => unit.incidentId === call.id)
  ) {
    return 'Both crews are assigned. Watch their arrival on the map.';
  }
  if (!call.knowledge.location) {
    return channel === 'caller'
      ? 'Ask which building and entrance the crews should meet her at.'
      : 'Switch to Caller and confirm a meeting point first.';
  }
  if (!call.knowledge.facts.some((fact) => fact.id === 'breathing')) {
    return channel === 'caller'
      ? 'Location confirmed. Ask “Is anyone hurt or having trouble breathing?”'
      : 'Switch to Caller to find out whether anyone needs medical help.';
  }
  if (assigned.length)
    return 'Check the unit roster. One or more crews already have an assignment.';
  return channel === 'caller'
    ? 'Switch to Radio. Tell the crews where to meet her and who needs help.'
    : 'Try “Send both crews to the east lobby. One neighbour is struggling to breathe.”';
}

export function respondToCase(
  shift: Shift,
  incident: string,
  channel: Channel,
  intent: string,
  transmission = '',
): Line {
  const world = shift.snapshot();
  const call = world.incidents[0];
  const units = world.units.filter((unit) => crewIds.includes(unit.id));
  if (
    world.phase !== 'running' ||
    call.id !== incident ||
    call.call !== 'active'
  )
    return 'unknown';
  if (channel === 'caller') {
    if (
      ['location', 'smoke', 'breathing'].includes(intent) &&
      shift.submit({
        type: 'disclose',
        incident,
        fact: intent,
      }).ok
    )
      return intent as Line;
    return 'unknown';
  }
  const occupied = units.filter((unit) => unit.status !== 'available');
  const status = !occupied.length
    ? 'standby'
    : occupied.length === units.length &&
        occupied.every((unit) => unit.incidentId === incident)
      ? 'progress'
      : 'unavailable';
  if (intent === 'status') return status;
  // Even an incorrect model label cannot turn a negative order or a status query into movement.
  if (
    /\b(?:not|never|if|hold|wait|stand by|stand down|cancel|only|instead|west|north|south)\b|don['’]?t|haven['’]?t/i.test(
      transmission,
    )
  )
    return 'clarify';
  if (/^(?:are|have|did|where|status)\b/i.test(transmission.trim()))
    return status;
  if (
    !['dispatch', 'dispatch_medical'].includes(intent) ||
    call.call !== 'active'
  )
    return 'clarify';
  if (!call.knowledge.location) return 'needLocation';
  if (occupied.length) return status;
  const medicalRelayed =
    intent === 'dispatch_medical' &&
    call.knowledge.facts.some((fact) => fact.id === 'breathing');
  for (const unit of units) {
    const result = shift.submit({
      type: 'dispatch',
      incident,
      unit: unit.id,
      ...(medicalRelayed && unit.id === 'M-03'
        ? { breathingReport: true }
        : {}),
    });
    if (!result.ok) {
      for (const assigned of shift
        .snapshot()
        .units.filter((item) => crewIds.includes(item.id))) {
        if (assigned.status !== 'available')
          shift.submit({ type: 'recall', unit: assigned.id, incident });
      }
      return 'clarify';
    }
  }
  return medicalRelayed ? 'medicalReadback' : 'rolling';
}
