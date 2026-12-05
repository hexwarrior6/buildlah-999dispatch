import { z } from 'zod';
import type { Command } from '../session/commands';

export type Channel =
  | { role: 'caller'; incident: string }
  | { role: 'crew'; unit: string; incident: string };

const replySchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('disclose'), fact: z.string().min(1) }),
  z.object({ type: z.literal('dispatch') }),
  z.object({ type: z.literal('clarify'), text: z.string().min(1) }),
]);

// One turn accepts at most one action. Close it when the channel changes.
function createTurn(submit: (command: Command) => { ok: true } | { ok: false; error: { message: string } }, address: Channel) {
  let open = true;
  return {
    close() { open = false; },
    respond(input: unknown): { ok: boolean; message?: string } {
      if (!open) return { ok: false, message: 'This turn has ended.' };
      const reply = replySchema.safeParse(input);
      if (!reply.success) return { ok: false, message: 'Unknown radio message.' };
      const action = reply.data;
      if (action.type === 'clarify') {
        open = false;
        return { ok: true, message: action.text };
      }
      const incident = address.incident;
      let command: Command;
      if (action.type === 'disclose' && address.role === 'caller') {
        command = { type: 'disclose', incident, fact: action.fact };
      } else if (action.type === 'dispatch' && address.role === 'crew') {
        command = { type: 'dispatch', incident, unit: address.unit };
      } else {
        return { ok: false, message: 'Action unavailable on this channel.' };
      }
      const result = submit(command);
      if (result.ok) open = false;
      return result.ok ? { ok: true } : { ok: false, message: result.error.message };
    },
  };
}

export function createChannelRouter(submit: Parameters<typeof createTurn>[0]) {
  let current: ReturnType<typeof createTurn> | undefined;
  return {
    open(address: Channel) {
      current?.close();
      current = createTurn(submit, address);
      return current;
    },
    close() { current?.close(); },
  };
}
