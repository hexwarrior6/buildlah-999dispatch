import type { CallerKnowledge, IncidentView, UnitView } from '../simulation';
import type { Channel, createChannelRouter } from '../communication/channel';

export type Speaker =
  | { role: 'caller'; name: string; personality: string; opening: string; facts: CallerKnowledge['facts']; disclosed: string[] }
  | { role: 'crew'; id: string; status: UnitView['status']; etaMs?: number; destination?: string };

export function callerContext(knowledge: CallerKnowledge, call: IncidentView): Speaker {
  return {
    role: 'caller', name: knowledge.name, personality: knowledge.personality,
    opening: knowledge.opening, facts: knowledge.facts,
    disclosed: call.knowledge.facts.map(fact => fact.id),
  };
}

export function crewContext(unit: UnitView, call: IncidentView): Speaker {
  const assignedHere = unit.status !== 'available' && unit.incidentId === call.id;
  return {
    role: 'crew', id: unit.id, status: unit.status,
    etaMs: assignedHere ? unit.etaMs : undefined,
    destination: assignedHere ? call.knowledge.location?.label : undefined,
  };
}

// UI supplies a scripted topic in training. A live adapter receives the actual
// utterance and returns a candidate action; the simulation validates it again.
export type Utterance = { text: string; training?: { fact: string } | 'dispatch' };
export interface DialogueProvider {
  reply(speaker: Speaker, utterance: Utterance): Promise<unknown>;
}

export const scriptedDialogue: DialogueProvider = {
  async reply(speaker, utterance) {
    const topic = utterance.training;
    if (speaker.role === 'crew' && topic === 'dispatch') return { type: 'dispatch' };
    if (speaker.role === 'caller' && typeof topic === 'object') {
      const fact = speaker.facts.find(item => item.id === topic.fact);
      if (fact) return { type: 'disclose', fact: fact.id };
    }
    return { type: 'clarify', text: 'Select a training question or radio order.' };
  },
};

export async function converse(router: ReturnType<typeof createChannelRouter>, address: Channel,
  speaker: Speaker, utterance: Utterance, provider: DialogueProvider) {
  const turn = router.open(address);
  try {
    return turn.respond(await provider.reply(speaker, utterance));
  } catch {
    return { ok: false, message: 'Radio unavailable. Try again.' };
  } finally {
    turn.close();
  }
}
