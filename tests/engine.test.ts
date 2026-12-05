import { describe, expect, it } from 'vitest';
import {
  answerCall,
  createInitialState,
  dispatchUnit,
  endShift,
  recordFact,
  resolveIncident,
  setAssessment,
  tickSimulation,
} from '../shared/engine.js';

describe('Deterministic Dispatch Game Engine', () => {
  it('blocks dispatch until incident location is confirmed', () => {
    const initial = createInitialState();
    const answered = answerCall(initial, 'inc-fire-toa-payoh').state;
    const attempt = dispatchUnit(answered, 'inc-fire-toa-payoh', 'F-01');

    expect(attempt.ok).toBe(false);
    expect(attempt.error).toMatch(/location/i);
    expect(attempt.state.units['F-01'].status).toBe('available');
  });

  it('prevents double-dispatching an already busy unit', () => {
    let state = createInitialState();
    state = answerCall(state, 'inc-fire-toa-payoh').state;
    state = recordFact(state, 'inc-fire-toa-payoh', 'location').state;
    state = recordFact(state, 'inc-medical-tampines', 'location').state;

    const first = dispatchUnit(state, 'inc-fire-toa-payoh', 'M-01');
    expect(first.ok).toBe(true);
    expect(first.state.units['M-01'].status).toBe('en_route');

    const second = dispatchUnit(first.state, 'inc-medical-tampines', 'M-01');
    expect(second.ok).toBe(false);
    expect(second.error).toMatch(/en route/i);
  });

  it('resolves an incident deterministically with S-grade when all facts and required units arrive', () => {
    let state = createInitialState();
    const id = 'inc-fire-toa-payoh';

    state = answerCall(state, id).state;
    state = recordFact(state, id, 'location').state;
    state = recordFact(state, id, 'incident_type').state;
    state = recordFact(state, id, 'casualties').state;
    state = recordFact(state, id, 'hazards').state;
    state = setAssessment(state, id, 'fire', 'critical').state;

    state = dispatchUnit(state, id, 'F-01').state;
    state = dispatchUnit(state, id, 'M-01').state;

    // Advance simulation until both units arrive and complete on-scene resolution
    for (let i = 0; i < 40; i++) {
      state = tickSimulation(state, 1);
    }

    const incident = state.incidents[id];
    expect(incident.status).toBe('resolved');
    expect(incident.evaluation?.score).toBe(100);
    expect(incident.evaluation?.grade).toBe('S');
    expect(incident.evaluation?.missingServices).toEqual([]);
    // Units released back to available after resolution
    expect(state.units['F-01'].status).toBe('available');
    expect(state.units['M-01'].status).toBe('available');
  });

  it('penalizes missing required services when resolved manually', () => {
    let state = createInitialState();
    const id = 'inc-fire-toa-payoh';

    state = answerCall(state, id).state;
    state = recordFact(state, id, 'location').state;
    // Dispatch only fire, missing medical
    state = dispatchUnit(state, id, 'F-01').state;

    const resolved = resolveIncident(state, id).state;
    expect(resolved.incidents[id].status).toBe('resolved');
    expect(resolved.incidents[id].evaluation?.missingServices).toEqual(['medical']);
    expect(resolved.incidents[id].evaluation?.score).toBeLessThan(70);
  });

  it('puts current active call on hold when answering another call', () => {
    let state = createInitialState();
    state = answerCall(state, 'inc-fire-toa-payoh').state;
    expect(state.incidents['inc-fire-toa-payoh'].status).toBe('active');

    state = answerCall(state, 'inc-medical-tampines').state;
    expect(state.incidents['inc-fire-toa-payoh'].status).toBe('on_hold');
    expect(state.incidents['inc-medical-tampines'].status).toBe('active');
  });

  it('evaluates all unresolved incidents when shift ends', () => {
    const state = endShift(createInitialState());
    expect(state.shiftEnded).toBe(true);
    for (const inc of Object.values(state.incidents)) {
      expect(inc.status).toBe('resolved');
      expect(inc.evaluation).not.toBeNull();
    }
  });
});
