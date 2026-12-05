import { z } from 'zod';
import type { OperatorSession, Result } from '../simulation';

const id = z.string().min(1).max(100);
export const commandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('call'), incident: id, action: z.enum(['answer', 'hold', 'end']) }),
  z.object({ type: z.literal('disclose'), incident: id, fact: id }),
  z.object({ type: z.literal('dispatch'), incident: id, unit: id, breathingReport: z.literal(true).optional() }),
  z.object({ type: z.literal('recall'), incident: id, unit: id }),
  z.object({ type: z.literal('advance'), milliseconds: z.number().int().positive().max(150000) }),
  z.object({ type: z.literal('finish') }),
]);
export type Command = z.infer<typeof commandSchema>;

export function execute(operator: OperatorSession, command: Command): Result<unknown> {
  switch (command.type) {
    case 'call': return operator.updateIncident(command.incident, { type: command.action });
    case 'disclose': return operator.updateIncident(command.incident, { type: 'reveal_fact', factId: command.fact });
    case 'dispatch': return operator.createDispatch(command.incident, command.unit);
    case 'recall': return operator.cancelDispatch(command.unit, command.incident);
    case 'advance': return operator.advanceSimulation(command.milliseconds);
    case 'finish': return operator.finishShift();
  }
}
