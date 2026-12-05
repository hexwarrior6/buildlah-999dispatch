import { expect, it } from 'vitest';
import { respondToCase, type Channel } from '../src/demo/case';

import { createShift, restoreShift } from '../src/session/shift';

function setup() {
  const shift = createShift();
  const incident = shift.snapshot().incidents[0].id;
  return {
    snapshot: shift.snapshot,
    answer: () => shift.submit({ type: 'call', incident, action: 'answer' }),
    advance: () => shift.submit({ type: 'advance', milliseconds: 1000 }),
    respond: (channel: Channel, intent: string, text = '') =>
      respondToCase(shift, incident, channel, intent, text),
    medicalRelayed: () =>
      restoreShift(shift.save()).hasBreathingReport(incident),
  };
}

it('lets the operator gather evidence and mobilize both services with one assignment', () => {
  const game = setup();
  expect(game.snapshot().incidents).toHaveLength(1);
  expect(game.respond('caller', 'location')).toBe('unknown');
  game.answer();
  expect(game.respond('crew', 'dispatch')).toBe('needLocation');
  expect(game.respond('caller', 'dispatch')).toBe('unknown');
  for (const fact of ['smoke', 'location', 'breathing'])
    expect(game.respond('caller', fact)).toBe(fact);
  expect(game.respond('crew', 'status')).toBe('standby');
  expect(game.respond('crew', 'dispatch')).toBe('rolling');
  expect(game.respond('crew', 'dispatch')).toBe('progress');
  for (let i = 0; i < 24; i++) game.advance();
  expect(game.snapshot().incidents.map((c) => c.status)).toEqual(['resolved']);
});
it('distinguishes radio orders from negatives, questions and conflicting destinations even when the model proposes dispatch', () => {
  const game = setup();
  game.answer();
  game.respond('caller', 'location');
  for (const text of [
    "Don't dispatch both crews",
    'Respond to the west lobby',
    'Send M-03 only',
    'Dispatch both crews if I confirm',
  ]) {
    expect(game.respond('crew', 'dispatch', text)).toBe('clarify');
  }
  expect(
    game.respond('crew', 'dispatch', 'Are you already at the east lobby?'),
  ).toBe('standby');
  expect(
    game.respond('crew', 'dispatch', 'Send both crews to the east lobby.'),
  ).toBe('rolling');
});

it('reads back a medical handoff only if discovered and transmitted on the radio', () => {
  const text =
    'Send both crews to the east lobby. One neighbour is struggling to breathe.';
  const intent = 'dispatch_medical';
  for (const verify of [true, false]) {
    const game = setup();
    game.answer();
    game.respond('caller', 'location');
    if (verify) game.respond('caller', 'breathing');
    expect(game.respond('crew', intent, text)).toBe(
      verify ? 'medicalReadback' : 'rolling',
    );
    expect(game.medicalRelayed()).toBe(verify);
  }
});
