import { defaultScoreWeights } from './scoring';
import type { EngineOptions, Fact, Location, Position } from './types';

export const MAX_CLOCK_MS = 2 ** 48;

function requireConfig(condition: boolean, message: string) {
  if (!condition) throw new RangeError(message);
}

function milliseconds(value: number, min: number) {
  return Number.isSafeInteger(value) && value >= min && value <= MAX_CLOCK_MS;
}

function validPosition({ x, y }: Position) {
  return Number.isFinite(x) && Number.isFinite(y);
}

function uniqueIds(items: readonly { id: string }[]) {
  return items.every(item => item.id.length > 0) && new Set(items.map(item => item.id)).size === items.length;
}

export function copyFact({ id, text }: Fact): Fact {
  return { id, text };
}

export function copyLocation({ label, position: { x, y } }: Location): Location {
  return { label, position: { x, y } };
}

export function configure(options: EngineOptions) {
  const scenarios = structuredClone(options.scenarios ?? []);
  const units = structuredClone(options.units ?? []);
  const schedule = [...(options.schedule ?? [])]
    .map(({ atMs, scenarioId }) => ({ atMs, scenarioId }))
    .sort((a, b) => a.atMs - b.atMs);
  const seed = options.seed ?? 0;
  const { shiftDurationMs } = options;

  requireConfig(Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff, 'Seed must be an unsigned 32-bit integer.');
  requireConfig(shiftDurationMs === undefined || milliseconds(shiftDurationMs, 1), 'Invalid shift duration.');
  requireConfig(uniqueIds(units), 'Unit IDs must be nonempty and unique.');
  requireConfig(uniqueIds(scenarios), 'Scenario IDs must be nonempty and unique.');
  for (const unit of units) {
    requireConfig(validPosition(unit.position) && Number.isFinite(unit.speed) && unit.speed > 0, `${unit.id}: invalid position or speed.`);
  }
  for (const { id, truth, caller, questions = [], essentialFactIds } of scenarios) {
    const { requiredResources, resolution } = truth;
    requireConfig(validPosition(truth.location.position), `${id}: invalid incident position.`);
    requireConfig(milliseconds(resolution.deadlineMs, 1) && milliseconds(resolution.workMs, 1), `${id}: invalid resolution timing.`);
    requireConfig(requiredResources.length > 0 && requiredResources.every(({ count }) => Number.isSafeInteger(count) && count > 0) &&
      new Set(requiredResources.map(({ type }) => type)).size === requiredResources.length, `${id}: expected positive counts and one requirement per unit type.`);
    requireConfig(uniqueIds([...truth.hiddenFacts, ...caller.facts]), `${id}: fact IDs must be nonempty and disjoint.`);
    const callerIds = new Set(caller.facts.map(fact => fact.id));
    requireConfig((caller.locationReport === undefined || (
      callerIds.has(caller.locationReport.factId) && validPosition(caller.locationReport.location.position)
    )) &&
      new Set(essentialFactIds).size === essentialFactIds.length &&
      essentialFactIds.every(factId => callerIds.has(factId)), `${id}: location and essential facts must reference caller facts.`);
    requireConfig(new Set(questions.map(question => question.factId)).size === questions.length &&
      questions.every(question => question.prompt.trim().length > 0 && callerIds.has(question.factId)),
    `${id}: each question must reference a distinct caller fact and contain a prompt.`);
  }
  const scenarioIds = new Set(scenarios.map(scenario => scenario.id));
  for (const { atMs, scenarioId } of schedule) {
    requireConfig(milliseconds(atMs, 0) && (shiftDurationMs === undefined || atMs < shiftDurationMs), 'Invalid scheduled time.');
    requireConfig(scenarioId === undefined ? scenarios.length > 0 : scenarioIds.has(scenarioId), 'Unknown scheduled scenario.');
  }
  const weights = { ...defaultScoreWeights, ...options.scoreWeights };
  const configuredWeights = Object.keys(defaultScoreWeights) as (keyof typeof weights)[];
  requireConfig(configuredWeights.every(key => Number.isFinite(weights[key]) && weights[key] >= 0) &&
    configuredWeights.reduce((sum, key) => sum + weights[key], 0) === 100, 'Score weights must be nonnegative and sum to 100.');

  return { scenarios, units, schedule, seed, shiftDurationMs, weights };
}
