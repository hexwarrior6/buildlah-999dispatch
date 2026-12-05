import { countCovered } from './dispatch';
import type { IncidentScore, ResourceRequirement, ResponseUnitType, ScoreWeights } from './types';

export const defaultScoreWeights: Readonly<ScoreWeights> = Object.freeze({
  responseTime: 25,
  dispatchAccuracy: 20,
  informationGathering: 15,
  resourceManagement: 10,
  resolution: 25,
  unhandled: 5,
});

export interface ScoreInput {
  incidentId: string;
  resolved: boolean;
  answered: boolean;
  responseMs?: number;
  deadlineMs: number;
  requirements: readonly ResourceRequirement[];
  assignedTypes: readonly ResponseUnitType[];
  dispatchCount: number;
  essentialFacts: number;
  knownEssentialFacts: number;
}

export function scoreIncident(input: ScoreInput, weights: ScoreWeights): IncidentScore {
  const needed = input.requirements.reduce((sum, item) => sum + item.count, 0);
  const useful = countCovered(input.requirements, input.assignedTypes);
  const points: ScoreWeights = {
    responseTime: input.responseMs === undefined
      ? 0
      : weights.responseTime * Math.max(0, input.deadlineMs - input.responseMs) / input.deadlineMs,
    dispatchAccuracy: weights.dispatchAccuracy * useful / needed,
    informationGathering: weights.informationGathering * (input.essentialFacts === 0
      ? Number(input.answered)
      : input.knownEssentialFacts / input.essentialFacts),
    resourceManagement: weights.resourceManagement * (input.dispatchCount === 0 ? 0 : useful / input.dispatchCount),
    resolution: weights.resolution * Number(input.resolved),
    unhandled: weights.unhandled * Number(input.answered),
  };
  return { incidentId: input.incidentId, total: Object.values(points).reduce((sum, value) => sum + value, 0), points };
}
