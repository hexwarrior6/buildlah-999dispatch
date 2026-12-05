import { expect, test } from '@playwright/test';

test.beforeEach(async ({page}) => {
  await page.route('**/api/voice/demo/status', r => r.fulfill({json:{live:false}}));
});

test('operate a shift, reload a saved call and complete the debrief', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Sector map' })).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  const canvas = await page.locator('canvas.maplibregl-canvas').boundingBox();
  expect(canvas?.height).toBeGreaterThan(300);
  await page.getByRole('button', { name: 'Answer call' }).click();
  await page.getByRole('button', { name: 'Case notes' }).click();
  await page.getByRole('button', { name: 'Where are you?' }).click();
  await page.getByRole('button', { name: 'Dispatch F-06' }).click();
  await page.getByRole('button', { name: 'Dispatch M-03' }).click();
  await page.getByRole('button', { name: 'Save shift' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Shift saved.' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Load shift' }).click();
  await page.getByRole('button', {name:'Case notes'}).click();
  await expect(page.getByText('Maple Court in Toa Payoh, east lobby.', { exact: true })).toBeVisible();
  for (let step = 0; step < 3; step++) await page.getByRole('button', { name: 'Advance 10s' }).click();
  await page.getByRole('button', { name: 'End shift' }).click();
  await expect(page.getByText(/^1 resolved · 1 failed/)).toBeVisible();
});

test('desk navigation opens live panels and directory choices return to dispatch', async ({page})=>{
  await page.goto('/');
  const nav=page.getByRole('navigation',{name:'Desk panels'});
  for(const [tab,title] of [['Units','Unit directory'],['Incidents','Incident register'],['Intel','Operational intelligence'],['Reports','Shift report']]){
    const button=nav.getByRole('button',{name:tab,exact:true});
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed','true');
    await expect(page.getByRole('region',{name:title})).toBeVisible();
  }
  await nav.getByRole('button',{name:'Units',exact:true}).click();
  await page.getByRole('region',{name:'Unit directory'}).getByRole('button',{name:'F-06'}).click();
  await expect(page.locator('.identity strong')).toHaveText('F-06');
  await expect(nav.getByRole('button',{name:'Dispatch',exact:true})).toHaveAttribute('aria-pressed','true');
  const clock=page.locator('.shift-clock b');
  const initial=await clock.innerText();
  await page.getByRole('button',{name:'Play at 2×'}).click();
  await expect(clock).not.toHaveText(initial);
  await page.getByRole('button',{name:'Pause clock'}).click();
});

test('scrolling the fleet in a short window keeps panel headers and filters stationary',async ({page})=>{
  await page.setViewportSize({width:1280,height:560});
  await page.goto('/');
  const roster=page.locator('.roster');
  await expect(roster).toBeVisible();
  const fixed=page.locator('.left-rail h2, #units .filters');
  const positions=()=>fixed.evaluateAll(elements=>elements.map(e=>e.getBoundingClientRect().top));
  const before=await positions();
  await roster.hover();
  await page.mouse.wheel(0,400);
  await expect.poll(()=>roster.evaluate(e=>e.scrollTop)).toBeGreaterThan(0);
  expect(await positions()).toEqual(before);
});

test('live clock, calls and shift changes keep controls in their slots', async ({page}) => {
  await page.setViewportSize({width: 1366, height: 768});
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const positions = (selector: string) => page.locator(selector).evaluateAll(elements =>
    elements.map(element => {
      const {x, y, width, height} = element.getBoundingClientRect();
      return [x, y, width, height];
    }),
  );
  const fixed = '.playback button, .shift-clock, .fullscreen, .call-queue, .call-panel article .primary, footer .tools button, footer .fleet-overview';
  const before = await positions(fixed);
  await page.getByRole('button', {name: 'Answer call', exact: true}).click();
  await page.getByRole('button', {name:'Case notes'}).click();
  await page.getByRole('button', {name: 'Where are you?', exact: true}).click();
  await page.getByRole('button', {name: 'Dispatch F-06'}).click();
  for (let index = 0; index < 6; index++) {
    await page.getByRole('button', {name: 'Advance 10s'}).click();
    expect(await positions(fixed)).toEqual(before);
  }
  await expect(page.locator('.queue button')).toHaveCount(3);
  await page.getByRole('button', {name: 'End shift'}).click();
  await expect(page.getByRole('button', {name: 'Start new shift'})).toBeVisible();
  expect(await positions(fixed)).toEqual(before);
});

test('car pixels keep a fixed size while their positions track the streets', async ({page}) => {
  // Substitute one high-contrast silhouette so measurements read the actual WebGL framebuffer.
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 192;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ff00ff';
    ctx.fillRect(0, 64, 192, 64);
    return canvas.toDataURL().split(',')[1];
  });
  await page.route('**/art/fire-side.webp', r => r.fulfill({contentType: 'image/png', body: Buffer.from(png, 'base64')}));
  await page.goto('/');
  await expect(page.locator('.sector')).toHaveAttribute('data-ready', 'true');
  await page.getByRole('button', {name: 'Map zoom 1×'}).click();
  await page.locator('.unit-select').filter({hasText: 'F-06'}).click();
  const pixels = async () => {
    const png = await page.screenshot();
    return page.evaluate(async base64 => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + base64;
      await image.decode();
      const c = document.createElement('canvas');
      c.width = image.width; c.height = image.height;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(image, 0, 0);
      const {data} = ctx.getImageData(0, 0, c.width, c.height);
      let left = c.width, right = -1, top = c.height, bottom = -1;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] < 210 || data[i + 1] > 50 || data[i + 2] < 210) continue;
        const x = i / 4 % c.width, y = Math.floor(i / 4 / c.width);
        left = Math.min(left, x); right = Math.max(right, x);
        top = Math.min(top, y); bottom = Math.max(bottom, y);
      }
      const x = (left + right) / 2, y = (top + bottom) / 2, width = right - left + 1;
      // Read the selected call sign's cyan ink immediately below the test vehicle.
      let l = c.width, r = -1, t = c.height, b = -1;
      if (width > 0) {
        for (let yy = bottom + 1; yy < Math.min(c.height, y + width * 1.6); yy++) {
          for (let xx = Math.max(0, Math.floor(x - width * 2)); xx < Math.min(c.width, x + width * 2); xx++) {
            const i = (yy * c.width + xx) * 4;
            if (data[i] < 116 || data[i + 1] - data[i] < 38 || data[i + 2] < 178) continue;
            l = Math.min(l, xx); r = Math.max(r, xx); t = Math.min(t, yy); b = Math.max(b, yy);
          }
        }
      }
      return {x, y, width, textWidth: r - l + 1, textHeight: b - t + 1, anchor: t - y};
    }, png.toString('base64'));
  };
  await expect.poll(async () => (await pixels()).width).toBeGreaterThan(4);
  await expect.poll(async () => (await pixels()).textWidth).toBeGreaterThan(0);
  const start = await pixels();
  // Double-click just off the car. Its distance from this point must double with the road,
  // while the vehicle and its call sign keep the same pixel size.
  const pivot = { x: start.x + 45, y: start.y - 32 };
  await page.mouse.dblclick(pivot.x, pivot.y);
  await expect.poll(async () => Math.abs((await pixels()).x - (2 * start.x - pivot.x))).toBeLessThan(3);
  const near = await pixels();
  expect(Math.abs(near.y - (2 * start.y - pivot.y))).toBeLessThan(3);
  expect(Math.abs(near.width - start.width)).toBeLessThan(3);

  await page.mouse.move(pivot.x, pivot.y);
  await page.mouse.down();
  await page.mouse.move(pivot.x + 60, pivot.y + 40, { steps: 8 });
  await page.waitForTimeout(220); // Release after inertial panning has expired.
  await page.mouse.up();
  const moved = await pixels();
  expect(Math.abs(moved.x - near.x - 60)).toBeLessThan(3);
  expect(Math.abs(moved.y - near.y - 40)).toBeLessThan(3);
  expect(Math.abs(moved.width - near.width)).toBeLessThan(2);

  await page.mouse.click(moved.x, moved.y);
  await page.getByRole('button', {name: 'Select S-05', exact: true}).click();
  await expect(page.locator('.identity strong')).toHaveText('S-05');
  await page.mouse.click(moved.x, moved.y);
  await page.getByRole('button', {name: 'Select F-06', exact: true}).click();
  await expect(page.locator('.identity strong')).toHaveText('F-06');

  const outPivot = {x: moved.x + 45, y: moved.y - 32};
  await page.keyboard.down('Shift');
  await page.mouse.dblclick(outPivot.x, outPivot.y);
  await page.keyboard.up('Shift');
  await expect.poll(async () => Math.abs((await pixels()).x - (outPivot.x + moved.x) / 2)).toBeLessThan(3);
  const far = await pixels();
  expect(Math.abs(far.y - (outPivot.y + moved.y) / 2)).toBeLessThan(3);
  expect(Math.abs(far.width - start.width)).toBeLessThan(3);
  const closePivot = {x: far.x + 10, y: far.y - 16};
  let previous = far;
  for (const factor of [2, 4]) {
    await page.mouse.dblclick(closePivot.x, closePivot.y);
    const expected = {x: closePivot.x + (previous.x - closePivot.x) * 2, y: closePivot.y + (previous.y - closePivot.y) * 2};
    await expect.poll(async () => Math.abs((await pixels()).x - expected.x)).toBeLessThan(3);
    const current = await pixels();
    expect(Math.abs(current.y - expected.y)).toBeLessThan(3);
    expect(Math.abs(current.width - start.width), factor + '× width').toBeLessThan(3);
    for (const metric of ['textWidth', 'textHeight', 'anchor'] as const) {
      expect(Math.abs(current[metric] - start[metric]), metric + ' at ' + factor + '×').toBeLessThan(2);
    }
    previous = current;
  }
});

test('the three map scales cover direct selection, wheel bursts, keyboard, pinch and incident framing', async ({page}) => {
  await page.goto('/');
  await expect(page.locator('.sector')).toHaveAttribute('data-ready', 'true');
  const controls = page.getByRole('group', {name: 'Map zoom'});
  const active = controls.locator('[aria-pressed=true]');
  await expect(controls.getByRole('button')).toHaveText(['1×', '2×', '4×']);
  for (const scale of [1, 2, 4, 1]) {
    await controls.getByRole('button', {name: 'Map zoom ' + scale + '×'}).click();
    await expect(active).toHaveText(scale + '×');
  }
  const canvas = page.locator('canvas.maplibregl-canvas');
  await canvas.dispatchEvent('wheel', {deltaY: -120, clientX: 600, clientY: 320});
  await canvas.dispatchEvent('wheel', {deltaY: -360, clientX: 600, clientY: 320});
  await expect(active).toHaveText('2×');
  await canvas.focus();
  await page.keyboard.press('=');
  await expect(active).toHaveText('4×');
  await page.keyboard.press('=');
  await expect(active).toHaveText('4×');
  await page.keyboard.press('-');
  await expect(active).toHaveText('2×');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', {enabled:true, maxTouchPoints:2});
  for (const [type, halfSpan] of [['touchStart', 45], ['touchMove', 65], ['touchMove', 100], ['touchEnd', 0]] as const) {
    await cdp.send('Input.dispatchTouchEvent', {type, touchPoints: halfSpan ?
      [{id:1,x:600-halfSpan,y:320}, {id:2,x:600+halfSpan,y:320}] : []});
  }
  await expect(active).toHaveText('4×');
  expect(await page.evaluate(() => window.visualViewport?.scale)).toBe(1);
  await cdp.detach();
  await page.getByRole('combobox').selectOption('choices');
  await page.getByRole('button', {name: 'Answer call'}).click();
  await page.getByRole('button', {name: 'Where are you?'}).click();
  await expect(page.locator('.pin.incident')).toContainText('Maple Court');
  await expect(active).toHaveCount(1);
});
