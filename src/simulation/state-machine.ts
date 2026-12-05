import type { CallStatus, IncidentPhase } from './types';

export function isClosed(status: IncidentPhase) {
  return status === 'resolved' || status === 'failed';
}

const transitions: Record<IncidentPhase, readonly IncidentPhase[]> = {
  incoming: ['call_in_progress', 'failed'],
  call_in_progress: ['information_gathering', 'dispatched', 'failed'],
  information_gathering: ['dispatched', 'failed'],
  dispatched: ['responding', 'on_scene', 'information_gathering', 'failed'],
  responding: ['on_scene', 'information_gathering', 'failed'],
  on_scene: ['responding', 'information_gathering', 'resolved', 'failed'],
  resolved: [],
  failed: [],
};

export function transition(incident: { status: IncidentPhase }, next: IncidentPhase) {
  if (next === incident.status) return;
  if (!transitions[incident.status].includes(next)) {
    throw new Error(`Invalid engine transition: ${incident.status} -> ${next}`);
  }
  incident.status = next;
}

export function canChangeCall(call: CallStatus, action: 'answer' | 'hold' | 'end') {
  switch (action) {
    case 'answer': return call === 'queued' || call === 'held';
    case 'hold': return call === 'active';
    case 'end': return call === 'active' || call === 'held';
    default: return false;
  }
}
