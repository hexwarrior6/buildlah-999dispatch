import { expect, test } from '@playwright/test';
import { defaultFleet, defaultScenarios } from '../../src/content/singapore';

test('published dispatch artwork covers the fleet and scenarios at the standard resolution', async ({ page }) => {
  const vehicles = new Set([...defaultFleet.map(unit => unit.type), 'aerial_ladder']);
  const assets = [...vehicles].flatMap(type => ['map', 'side', 'portrait'].map(view => type + '-' + view));
  for (const service of ['police', 'fire', 'ambulance']) {
    assets.push(service + '-station', service + '-station-badge');
  }
  const markerNames: Record<string, string> = { traffic_accident: 'traffic', public_safety: 'public-safety' };
  const incidents = defaultScenarios.map(({ truth }) => markerNames[truth.kind] ?? truth.kind);
  for (const kind of new Set([...incidents, 'assault', 'suspicious', 'hazard', 'unknown'])) {
    assets.push('incident-' + kind);
  }

  await page.goto('/art/dispatch-icons.svg');
  const results = await page.evaluate(async names => Promise.all(names.map(async name => {
    const image = new Image();
    image.src = '/art/' + name + '.webp';
    await image.decode();
    return { name, width: image.naturalWidth, height: image.naturalHeight };
  })), assets);
  for (const { name, width, height } of results) {
    expect([width, height], name).toEqual([640, 640]);
  }
});

test('opening the SVG itself shows every control in the sprite', async ({ page }) => {
  await page.goto('/art/dispatch-icons.svg');
  const symbols = await page.locator('symbol').evaluateAll(nodes => nodes.map(node => node.id).sort());
  expect(symbols).toContain('answer-call');
  const visible = await page.locator('svg > g > use').evaluateAll(nodes => nodes.flatMap(node => {
    const use = node as SVGUseElement;
    const box = use.getBBox();
    return box.width + box.height > 0 ? [use.href.baseVal.slice(1)] : [];
  }).sort());
  expect(visible).toEqual(symbols);
});
