import { deepStrictEqual, equal, match, ok, throws } from 'node:assert/strict';
import { test } from 'vitest';
import { createEventEngine, type EngineOptions, type EventEngine, type IncidentScenario, type Result } from '../src/simulation';
import { defaultFleet, defaultScenarios, defaultSchedule } from '../src/content/singapore';

const location = { label: 'Fictional clinic', position: { x: 10, y: 0 } };

function scenario(id = 'clinic', deadlineMs = 3000): IncidentScenario {
  return {
    id, channel: 995,
    truth: {
      kind: 'medical', location, severity: 4, priority: 'high',
      hiddenFacts: [{ id: 'diagnosis', text: 'Private test diagnosis' }],
      requiredResources: [{ type: 'ambulance', count: 1 }],
      resolution: { deadlineMs, workMs: 500 },
    },
    caller: {
      name: 'Ari', personality: 'Calm', opening: 'A patient needs help.',
      locationReport: { factId: 'address', location },
      facts: [{ id: 'address', text: 'Fictional clinic' }, { id: 'symptoms', text: 'Patient is dizzy' }],
    },
    essentialFactIds: ['address', 'symptoms'],
  };
}

function fixture(options: EngineOptions = {}) {
  return createEventEngine({
    scenarios: [scenario()],
    units: [
      { id: 'M-1', type: 'ambulance', base: 'Clinic post', position: { x: 0, y: 0 }, speed: 10 },
      { id: 'M-2', type: 'ambulance', base: 'East post', position: { x: 30, y: 0 }, speed: 10 },
      { id: 'P-1', type: 'police', base: 'Clinic post', position: { x: 0, y: 0 }, speed: 20 },
    ],
    ...options,
  });
}

function value<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

function errorCode(result: Result<unknown>) {
  if (result.ok) throw new Error('Expected command failure.');
  return result.error.code;
}

function locate(engine: EventEngine, id: string) {
  value(engine.updateIncident(id, { type: 'answer' }));
  value(engine.updateIncident(id, { type: 'reveal_fact', factId: 'address' }));
}

test('creates unique incidents from preset and seeded picks, using all six default categories', () => {
  const engine = createEventEngine({ scenarios: defaultScenarios, units: defaultFleet, schedule: [] });
  equal(new Set(defaultScenarios.map(item => item.truth.kind)).size, 6);
  equal(new Set(defaultFleet.map(item => item.type)).size, 6);
  for (const definition of defaultScenarios) {
    const incident = value(engine.createIncident(definition.id));
    equal(incident.channel, definition.channel);
    equal(incident.status, 'incoming');
    match(incident.id, /^I-\d{4}$/);
    equal(incident.knowledge.location, undefined);
  }
  const random = value(engine.createIncident());
  equal(new Set(engine.listIncidents().map(({ id }) => id)).size, 7);
  equal(value(engine.getIncident(random.id)).createdAtMs, 0);
  equal(errorCode(engine.createIncident('missing')), 'unknown_scenario');
  for (const { truth } of defaultScenarios) {
    ok(Number.isFinite(truth.location.position.x) && Number.isFinite(truth.location.position.y));
  }
});

test('random generation repeats across worlds and explicit picks do not consume the stream', () => {
  function sequence(seed: number, preset: boolean) {
    const engine = createEventEngine({ scenarios: defaultScenarios, units: defaultFleet, seed, schedule: [] });
    return Array.from({ length: 12 }, () => {
      if (preset) value(engine.createIncident(defaultScenarios[0].id));
      const { id } = value(engine.createIncident());
      value(engine.updateIncident(id, { type: 'answer' }));
      return value(value(engine.createCallerSession(id)).getKnowledge()).opening;
    });
  }
  deepStrictEqual(sequence(42, false), sequence(42, true));
  ok(new Set(sequence(42, false)).size > 1);
  ok(JSON.stringify(sequence(42, false)) !== JSON.stringify(sequence(77, false)));
});

test('follows the incident lifecycle and releases units at the scene on completion', () => {
  const engine = fixture();
  const { id } = value(engine.createIncident());
  equal(value(engine.updateIncident(id, { type: 'answer' })).status, 'call_in_progress');
  equal(value(engine.updateIncident(id, { type: 'reveal_fact', factId: 'address' })).status, 'information_gathering');
  equal(value(engine.createDispatch(id, 'M-1')).status, 'en_route');
  equal(value(engine.getIncident(id)).status, 'dispatched');
  equal(value(engine.advanceSimulation(1)).incidents[0].status, 'responding');
  equal(value(engine.advanceSimulation(999)).incidents[0].status, 'on_scene');
  const snapshot = value(engine.advanceSimulation(500));
  equal(snapshot.incidents[0].status, 'resolved');
  equal(snapshot.incidents[0].call, 'ended');
  equal(snapshot.incidents[0].closedAtMs, 1500);
  equal(snapshot.units[0].status, 'available');
  deepStrictEqual(snapshot.units[0].position, location.position);
});

test('rejects invalid call actions, status writes, and dispatch without a reported location', () => {
  const engine = fixture();
  const { id } = value(engine.createIncident());
  equal(errorCode(engine.updateIncident(id, { type: 'hold' })), 'invalid_state');
  equal(errorCode(engine.updateIncident(id, { type: 'reveal_fact', factId: 'address' })), 'invalid_state');
  equal(errorCode(engine.createDispatch(id, 'M-1')), 'location_unknown');
  const snapshot = engine.getWorldSnapshot();
  // Simulates an untyped caller trying to bypass the command union.
  // @ts-expect-error Arbitrary state writes must not be on the public API.
  equal(errorCode(engine.updateIncident(id, { type: 'resolved' })), 'invalid_state');
  deepStrictEqual(engine.getWorldSnapshot(), snapshot);
  value(engine.advanceSimulation(3000));
  equal(errorCode(engine.updateIncident(id, { type: 'answer' })), 'invalid_state');
});

test('switching calls holds the previous caller and the operator can resume or end it', () => {
  const engine = fixture();
  const first = value(engine.createIncident()).id;
  const second = value(engine.createIncident()).id;
  value(engine.updateIncident(first, { type: 'answer' }));
  const caller = value(engine.createCallerSession(first));
  value(engine.updateIncident(second, { type: 'answer' }));
  equal(value(engine.getIncident(first)).call, 'held');
  equal(errorCode(caller.getKnowledge()), 'invalid_state');
  equal(value(engine.updateIncident(first, { type: 'answer' })).call, 'active');
  equal(value(engine.getIncident(second)).call, 'held');
  equal(value(engine.updateIncident(first, { type: 'end' })).call, 'ended');
  equal(errorCode(caller.revealFact('address')), 'invalid_state');
});

test('prevents double allocation, moves linearly, and recalls only the matching assignment', () => {
  const engine = fixture();
  const first = value(engine.createIncident()).id;
  const second = value(engine.createIncident()).id;
  locate(engine, first);
  locate(engine, second);
  const unit = value(engine.createDispatch(first, 'M-1'));
  deepStrictEqual(engine.getAvailableUnits('ambulance').map(unit => unit.id), ['M-2']);
  equal(errorCode(engine.createDispatch(first, 'M-1')), 'unit_unavailable');
  equal(errorCode(engine.createDispatch(second, 'M-1')), 'unit_unavailable');
  equal(errorCode(engine.cancelDispatch('M-1', second)), 'invalid_state');
  ok(unit.status === 'en_route');
  equal(unit.etaMs, 1000);
  equal(unit.agency, 'SCDF');
  const moved = value(engine.advanceSimulation(250)).units[0];
  ok(moved.status === 'en_route');
  equal(moved.etaMs, 750);
  deepStrictEqual(moved.position, { x: 2.5, y: 0 });
  deepStrictEqual(value(engine.cancelDispatch('M-1', first)).position, moved.position);
  equal(value(engine.getIncident(first)).status, 'information_gathering');
  const rerouted = value(engine.createDispatch(second, 'M-1'));
  ok(rerouted.status === 'en_route');
  equal(rerouted.etaMs, 750);
  equal(errorCode(engine.cancelDispatch('M-1', first)), 'invalid_state');
});

test('uses an explicit pausable clock and caps a tick at the end of the shift', () => {
  const engine = fixture({ shiftDurationMs: 1000, schedule: [{ atMs: 600 }] });
  equal(errorCode(engine.advanceSimulation(-1)), 'invalid_argument');
  equal(errorCode(engine.advanceSimulation(NaN)), 'invalid_argument');
  equal(errorCode(engine.advanceSimulation(0.3)), 'invalid_argument');
  value(engine.setSpeed(0.25));
  equal(value(engine.advanceSimulation(1)).timeMs, 0.25);
  value(engine.pause());
  equal(value(engine.advanceSimulation(500)).timeMs, 0.25);
  equal(errorCode(engine.createIncident()), 'invalid_state');
  value(engine.resume());
  value(engine.setSpeed(2));
  const end = value(engine.advanceSimulation(1000));
  equal(end.timeMs, 1000);
  equal(end.phase, 'finished');
  equal(end.incidents[0].createdAtMs, 600);
  equal(end.incidents[0].closedAtMs, 1000);
  equal(end.incidents[0].failureReason, 'shift_ended');
  deepStrictEqual(value(engine.advanceSimulation(1000)), end);
});

test('processes concurrent incidents and scheduled arrivals identically across tick partitions', () => {
  function run(deltas: number[]) {
    const engine = fixture({ schedule: [{ atMs: 1000 }, { atMs: 1200 }, { atMs: 1200 }] });
    const first = value(engine.createIncident()).id;
    const second = value(engine.createIncident()).id;
    locate(engine, first);
    locate(engine, second);
    value(engine.createDispatch(first, 'M-1'));
    value(engine.createDispatch(second, 'M-2'));
    for (const delta of deltas) value(engine.advanceSimulation(delta));
    return { snapshot: engine.getWorldSnapshot(), score: engine.calculateSessionScore() };
  }

  const large = run([5000]);
  deepStrictEqual(large, run(Array.from({ length: 100 }, () => 50)));
  deepStrictEqual(large.snapshot.incidents.map(incident => incident.closedAtMs), [1500, 2500, 4000, 4200, 4200]);
  equal(large.score.resolved, 2);
  equal(large.score.unhandled, 3);
});

test('requires all resource counts and uninterrupted work, then fails incomplete work at the deadline', () => {
  const initial = scenario();
  const twoUnits: IncidentScenario = {
    ...initial, truth: { ...initial.truth, requiredResources: [{ type: 'ambulance', count: 2 }] },
  };
  const engine = fixture({ scenarios: [twoUnits] });
  const { id } = value(engine.createIncident());
  locate(engine, id);
  value(engine.createDispatch(id, 'M-1'));
  value(engine.createDispatch(id, 'M-2'));
  equal(value(engine.advanceSimulation(1400)).incidents[0].status, 'on_scene');
  equal(value(engine.advanceSimulation(999)).incidents[0].status, 'on_scene');
  value(engine.cancelDispatch('M-1', id));
  value(engine.advanceSimulation(200));
  value(engine.createDispatch(id, 'M-1'));
  // Coverage resumes just after 2600 ms. The original work cannot count toward completion.
  const snapshot = value(engine.advanceSimulation(1000));
  equal(snapshot.incidents[0].status, 'failed');
  equal(snapshot.incidents[0].failureReason, 'deadline');
  equal(snapshot.incidents[0].closedAtMs, 3000);
  equal(engine.getAvailableUnits().length, 3);
});

test('completion on the deadline succeeds, but an arrival on the deadline is too late', () => {
  for (const [deadlineMs, expected] of [[1500, 'resolved'], [1000, 'failed']] as const) {
    const engine = fixture({ scenarios: [scenario('clinic', deadlineMs)] });
    const { id } = value(engine.createIncident());
    locate(engine, id);
    value(engine.createDispatch(id, 'M-1'));
    equal(value(engine.advanceSimulation(3000)).incidents[0].status, expected);
    equal(value(engine.getIncident(id)).closedAtMs, deadlineMs);
  }
});

test('scores resolved, missed, recalled, and pending cases with configurable weights', () => {
  const engine = fixture({
    scoreWeights: { responseTime: 30, dispatchAccuracy: 20, informationGathering: 10 },
  });
  const { id } = value(engine.createIncident());
  const missed = value(engine.createIncident()).id;
  locate(engine, id);
  equal(errorCode(engine.calculateIncidentScore(id)), 'score_pending');
  equal(engine.calculateSessionScore().pending, 2);
  value(engine.createDispatch(id, 'P-1'));
  value(engine.cancelDispatch('P-1', id));
  value(engine.createDispatch(id, 'M-1'));
  value(engine.advanceSimulation(3000));
  const score = value(engine.calculateIncidentScore(id));
  deepStrictEqual(score.points, {
    responseTime: 20, dispatchAccuracy: 20, informationGathering: 5,
    resourceManagement: 5, resolution: 25, unhandled: 5,
  });
  equal(score.total, 80);
  equal(value(engine.calculateIncidentScore(missed)).total, 0);
  equal(engine.calculateSessionScore().total, 40);
  equal(engine.calculateSessionScore().failed, 1);
});

test('isolates caller and operator views from truth, including when a caller reports a wrong location', () => {
  const original = scenario();
  const wrongLocation = { label: 'Reported corner', position: { x: 8, y: 0 } };
  const misleading: IncidentScenario = {
    ...original,
    caller: { ...original.caller, locationReport: { factId: 'address', location: wrongLocation } },
  };
  const engine = fixture({ scenarios: [misleading] });
  equal('createCallerSession' in engine.operator, false);
  equal('createIncident' in engine.operator, false);
  wrongLocation.position.x = 999;
  const { id } = value(engine.createIncident());
  const caller = value(engine.createCallerSession(id));
  equal(errorCode(caller.getKnowledge()), 'invalid_state');
  value(engine.updateIncident(id, { type: 'answer' }));
  const knowledge = value(caller.getKnowledge());
  equal(JSON.stringify(knowledge).includes('Private test diagnosis'), false);
  equal('truth' in knowledge, false);
  equal('requiredResources' in knowledge, false);
  equal(errorCode(caller.revealFact('diagnosis')), 'fact_unavailable');
  deepStrictEqual(value(engine.getIncident(id)).knowledge.facts, []);
  const { locationReport } = knowledge;
  ok(locationReport);
  locationReport.location.position.x = 111;
  value(caller.revealFact('address'));
  const operatorLocation = value(engine.getIncident(id)).knowledge.location;
  ok(operatorLocation);
  equal(operatorLocation.position.x, 8);
  operatorLocation.position.x = 123;
  const unit = value(engine.createDispatch(id, 'M-1'));
  ok(unit.status === 'en_route');
  equal(unit.destination.x, 8);
  const onScene = value(engine.advanceSimulation(800));
  equal(onScene.incidents[0].status, 'on_scene');
  equal(value(engine.advanceSimulation(2200)).incidents[0].status, 'failed');
  equal(value(engine.calculateIncidentScore(id)).points.responseTime, 0);
  equal(JSON.stringify(engine.getWorldSnapshot()).includes('Private test diagnosis'), false);
});

test('settles the default fixture shift with all three incidents resolved', () => {
  const engine = createEventEngine({ scenarios: defaultScenarios, units: defaultFleet, schedule: defaultSchedule, shiftDurationMs: 260000 });
  const orders = [
    { atMs: 0, units: ['F-06', 'M-03'] },
    { atMs: 55000, units: ['M-08'] },
    { atMs: 115000, units: ['T-02', 'M-08'] },
  ];
  let previousTime = 0;
  for (const { atMs, units } of orders) {
    const view = value(engine.advanceSimulation(atMs - previousTime)).incidents.find(item => item.createdAtMs === atMs);
    ok(view);
    equal(view.availableQuestions.length, 0);
    const answered = value(engine.operator.updateIncident(view.id, { type: 'answer' }));
    ok(answered.availableQuestions.length > 0);
    for (const { factId } of answered.availableQuestions) {
      value(engine.operator.updateIncident(view.id, { type: 'reveal_fact', factId }));
    }
    equal(value(engine.operator.getIncident(view.id)).availableQuestions.length, 0);
    for (const unit of units) value(engine.createDispatch(view.id, unit));
    previousTime = atMs;
  }
  const end = value(engine.advanceSimulation(260000 - previousTime));
  equal(end.phase, 'finished');
  equal(engine.calculateSessionScore().resolved, 3);
  equal(engine.calculateSessionScore().failed, 0);
  equal(engine.getAvailableUnits().length, defaultFleet.length);
});

test('rejects configuration that schedules unknown scenarios or exposes hidden fact IDs', () => {
  throws(() => fixture({ schedule: [{ atMs: 1000, scenarioId: 'missing' }] }), /Unknown scheduled scenario/);
  const initial = scenario();
  throws(() => fixture({ scenarios: [{ ...initial, essentialFactIds: ['diagnosis'] }] }), /reference caller facts/);
  throws(() => fixture({ scoreWeights: { resolution: 100 } }), /sum to 100/);
});
