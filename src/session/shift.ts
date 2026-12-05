import { callerContext, crewContext, converse, type DialogueProvider, type Utterance } from '../npc/conversation';
import { createChannelRouter, type Channel } from '../communication/channel';
import { roadAccess, roadRoute } from '../map/roadNetwork';
import { z } from 'zod';
import { defaultFleet, defaultScenarios, defaultSchedule } from '../content/singapore';
import { createEventEngine } from '../simulation';
import { commandSchema, execute, type Command } from './commands';

const saveSchema = z.object({
  format: z.literal(1),
  rules: z.union([z.literal(1), z.literal(2)]),
  content: z.literal('singapore-1'),
  seed: z.number().int().min(0).max(0xffffffff),
  commands: z.array(commandSchema),
});

const roadFleet = defaultFleet.map(unit => ({ ...unit, position: roadAccess(unit.position) }));
const roadScenarios = defaultScenarios.map(scenario => {
  const entry = structuredClone(scenario);
  entry.truth.location.position = roadAccess(scenario.truth.location.position);
  const report = entry.caller.locationReport;
  if (report) report.location.position = roadAccess(report.location.position);
  return entry;
});

export function createShift(seed = 42, rules: 1 | 2 = 2) {
  const engine = createEventEngine({
    seed, shiftDurationMs: 150000, schedule: defaultSchedule,
    scenarios: rules === 2 ? roadScenarios : defaultScenarios,
    units: rules === 2 ? roadFleet : defaultFleet,
    route: rules === 2 ? roadRoute : undefined,
  });
  const journal: Command[] = [];
  function submit(command: Command) {
    const parsed = commandSchema.safeParse(command);
    if (!parsed.success) return { ok: false as const, error: { message: 'Invalid shift command.' } };
    const result = execute(engine.operator, parsed.data);
    if (result.ok) {
      journal.push(parsed.data);
      if (command.type === 'call' || engine.operator.getWorldSnapshot().phase === 'finished') channels.close();
    }
    return result;
  }
  const channels = createChannelRouter(submit);
  return {
    closeChannel: channels.close,
    async speak(address: Channel, utterance: Utterance, provider: DialogueProvider) {
      const call = engine.operator.getIncident(address.incident);
      if (!call.ok) return { ok: false, message: call.error.message };
      if (address.role === 'caller') {
        const handle = engine.createCallerSession(address.incident);
        if (!handle.ok) return { ok: false, message: handle.error.message };
        const known = handle.value.getKnowledge();
        if (!known.ok) return { ok: false, message: known.error.message };
        return converse(channels, address, callerContext(known.value, call.value), utterance, provider);
      }
      const unit = engine.operator.getWorldSnapshot().units.find(item => item.id === address.unit);
      if (!unit) return { ok: false, message: 'Unknown unit.' };
      return converse(channels, address, crewContext(unit, call.value), utterance, provider);
    },
    submit,
    snapshot: engine.operator.getWorldSnapshot,
    debrief: engine.operator.calculateSessionScore,
    hasBreathingReport: (incident: string) => journal.some(c => c.type === 'dispatch' && c.incident === incident && c.breathingReport),
    save: () => saveSchema.parse({ format: 1, rules, content: 'singapore-1', seed, commands: journal }),
  };
}

export type Shift = ReturnType<typeof createShift>;
export function restoreShift(raw: unknown): Shift {
  const save = saveSchema.parse(raw);
  const shift = createShift(save.seed, save.rules);
  for (const command of save.commands) {
    const result = shift.submit(command);
    if (!result.ok) throw new Error('Invalid shift history: ' + result.error.message);
  }
  return shift;
}
