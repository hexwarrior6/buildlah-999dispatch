import type { IncidentScenario } from './types';

export function createIncidentGenerator(catalog: readonly IncidentScenario[], seed: number) {
  const byId = new Map(catalog.map(scenario => [scenario.id, scenario]));
  let random = seed >>> 0;
  let serial = 0;

  return (scenarioId?: string) => {
    // Explicit scenario selection does not consume the random stream.
    let scenario: IncidentScenario | undefined;
    if (scenarioId === undefined) {
      // Mulberry32 keeps all random state local to this engine.
      random = (random + 0x6D2B79F5) >>> 0;
      let mixed = Math.imul(random ^ (random >>> 15), random | 1);
      mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
      const fraction = ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
      scenario = catalog[Math.floor(fraction * catalog.length)];
    } else {
      scenario = byId.get(scenarioId);
    }
    if (!scenario) return;
    const id = 'I-' + String(++serial).padStart(4, '0');
    return { id, scenario };
  };
}
