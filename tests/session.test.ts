import { describe, expect, it } from 'vitest';
import { createShift, restoreShift } from '../src/session/shift';
import { scriptedDialogue } from '../src/npc/conversation';

describe('operator session', () => {
  it('isolates actor knowledge, records accepted commands and restores the exact result', async () => {
    const shift = createShift();
    const incident = shift.snapshot().incidents[0].id;
    const caller = { role: 'caller', incident } as const;
    const crew = { role: 'crew', incident, unit: 'F-06' } as const;
    expect((await shift.speak(crew, { text: 'Go', training: 'dispatch' }, scriptedDialogue)).ok).toBe(false);
    expect(shift.save().commands).toHaveLength(0);
    shift.submit({ type: 'call', incident, action: 'answer' });
    await shift.speak(caller, { text: 'Where?' }, {
      async reply(speaker) {
        expect(JSON.stringify(speaker)).not.toContain('ignition');
        return { type: 'disclose', fact: 'location' };
      },
    });
    expect((await shift.speak(crew, { text: 'Go there' }, {
      async reply(speaker) {
        expect(speaker).toEqual({ role: 'crew', id: 'F-06', status: 'available' });
        return { type: 'dispatch' };
      },
    })).ok).toBe(true);
    await shift.speak({ ...crew, unit: 'M-03' }, { text: 'Go there', training: 'dispatch' }, scriptedDialogue);
    shift.submit({ type: 'advance', milliseconds: 25000 });
    expect(shift.debrief().resolved).toBe(1);
    const restored = restoreShift(JSON.parse(JSON.stringify(shift.save())));
    expect(restored.snapshot()).toEqual(shift.snapshot());
    expect(restored.debrief()).toEqual(shift.debrief());
    expect(() => restoreShift({ ...shift.save(), rules: 0 })).toThrow();
    expect(() => restoreShift({ ...shift.save(), commands: [{ type: 'dispatch', incident, unit: 'F-06' }] })).toThrow();
  });

  it('drops a delayed disclosure when the call has been put on hold and resumed', async () => {
    const shift = createShift();
    const incident = shift.snapshot().incidents[0].id;
    shift.submit({ type: 'call', incident, action: 'answer' });
    let resolve!: (value: unknown) => void;
    const pending = shift.speak({ role: 'caller', incident }, { text: 'Which entrance?' }, {
      reply: () => new Promise(done => { resolve = done; }),
    });
    shift.submit({ type: 'call', incident, action: 'hold' });
    shift.submit({ type: 'call', incident, action: 'answer' });
    resolve({ type: 'disclose', fact: 'location' });
    expect((await pending).ok).toBe(false);
    expect(shift.snapshot().incidents[0].knowledge.location).toBeUndefined();
  });
});
