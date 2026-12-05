import { expect, test } from '@playwright/test';

test('dialogue choices reveal facts and dispatch the response group without typing', async ({
  page,
}) => {
  await page.route('**/api/voice/demo/status', (r) =>
    r.fulfill({ json: { live: true } }),
  );
  await page.goto('/');
  await page.getByRole('combobox').selectOption('choices');
  await page.getByRole('button', { name: 'Answer call' }).click();
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page.getByRole('log')).toContainText("There's smoke");
  await page.getByRole('button', { name: 'Where are you?' }).click();
  await expect(page.locator('.pin.incident')).toContainText(
    'Toa Payoh · Maple Court',
  );
  await page.getByRole('button', { name: 'What can you see?' }).click();
  await expect(page.locator('#call-hint')).toContainText('trouble breathing');
  await page
    .getByRole('button', { name: 'Is anyone having trouble breathing?' })
    .click();
  await expect(page.locator('#call-hint')).toContainText('Switch to Radio');
  await page.getByRole('button', { name: /Radio ·/ }).click();
  await page.getByRole('button', { name: 'Report your status.' }).click();
  await expect(page.getByRole('log')).toContainText('standing by');
  await page.getByRole('button', { name: /Tell the medics/ }).click();
  await expect(page.getByRole('log')).toContainText(
    'One patient short of breath',
  );
  await expect(page.getByText(/Case resolved · Medic Three/)).toBeVisible({
    timeout: 26000,
  });
  await page.getByRole('button', { name: 'Reports', exact: true }).click();
  await expect(
    page.getByRole('region', { name: 'Shift report' }),
  ).toContainText('I-0001');
});

test('answer opens the live line, plays incoming audio and streams the microphone until hold', async ({
  page,
}) => {
  await page.route('**/api/voice/demo/status', (r) =>
    r.fulfill({ json: { live: true } }),
  );
  await page.route('**/api/voice/demo/caller-session', (r) =>
    r.fulfill({
      json: {
        signedUrl: 'wss://api.elevenlabs.io/v1/convai/conversation?test',
        voiceId: 'test-voice',
      },
    }),
  );
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext();
      const oscillator = ctx.createOscillator(),
        dest = ctx.createMediaStreamDestination();
      oscillator.connect(dest);
      oscillator.start();
      Object.assign(window, { testTrack: dest.stream.getAudioTracks()[0] });
      return dest.stream;
    };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      document.documentElement.dataset.voicePlayed = 'true';
      return start.apply(this, args);
    };
  });
  let chunks = 0;
  await page.routeWebSocket('wss://api.elevenlabs.io/**', (ws) => {
    ws.onMessage((raw) => {
      const packet = JSON.parse(String(raw));
      if (packet.type === 'conversation_initiation_client_data') {
        expect(
          packet.conversation_config_override.agent.first_message,
        ).toContain("There's smoke");
        ws.send(
          JSON.stringify({
            type: 'conversation_initiation_metadata',
            conversation_initiation_metadata_event: {
              user_input_audio_format: 'pcm_16000',
              agent_output_audio_format: 'pcm_16000',
            },
          }),
        );
        ws.send(
          JSON.stringify({
            type: 'agent_response',
            agent_response_event: {
              agent_response: 'Hello? There is smoke here.',
            },
          }),
        );
        ws.send(
          JSON.stringify({
            type: 'audio',
            audio_event: {
              audio_base_64: Buffer.alloc(640).toString('base64'),
            },
          }),
        );
      } else if (packet.user_audio_chunk && ++chunks === 4) {
        ws.send(
          JSON.stringify({
            type: 'user_transcript',
            user_transcription_event: { user_transcript: 'Where are you?' },
          }),
        );
        ws.send(
          JSON.stringify({
            type: 'agent_response',
            agent_response_event: {
              agent_response: 'Maple Court, east lobby.',
            },
          }),
        );
      }
    });
  });
  await page.goto('/');
  await expect(page.getByRole('combobox')).toHaveValue('live');
  await page.getByRole('button', { name: 'Answer call' }).click();
  await expect(page.getByRole('log')).toContainText(
    'Hello? There is smoke here.',
  );
  await expect(page.locator('html')).toHaveAttribute(
    'data-voice-played',
    'true',
  );
  await expect(page.getByRole('log')).toContainText('Where are you?');
  await expect(page.locator('.pin.incident')).toContainText(
    'Toa Payoh · Maple Court',
  );
  expect(chunks).toBeGreaterThanOrEqual(4);
  await page.getByRole('button', { name: 'Hold call' }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as Window & { testTrack?: MediaStreamTrack }).testTrack
            ?.readyState,
      ),
    )
    .toBe('ended');
});

test('denied microphone leaves the player able to finish intake using choices', async ({
  page,
}) => {
  await page.route('**/api/voice/demo/status', (r) =>
    r.fulfill({ json: { live: true } }),
  );
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException('denied', 'NotAllowedError');
    };
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Answer call' }).click();
  await expect(page.getByRole('alert')).toContainText(
    'Microphone access was denied',
  );
  await page.getByRole('combobox').selectOption('choices');
  await page.getByRole('button', { name: 'Where are you?' }).click();
  await expect(page.locator('.pin.incident')).toContainText('Maple Court');
});

test('radio recording cannot dispatch after switching to dialogue choices', async ({
  page,
}) => {
  await page.route('**/api/voice/demo/status', (r) =>
    r.fulfill({ json: { live: true } }),
  );
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext();
      const oscillator = ctx.createOscillator(),
        output = ctx.createMediaStreamDestination();
      oscillator.connect(output);
      oscillator.start();
      return output.stream;
    };
  });
  await page.route('**/api/voice/demo/transcribe', (r) => {
    expect(r.request().postDataBuffer()?.length).toBeGreaterThan(0);
    return r.fulfill({ json: { text: 'Send both crews.' } });
  });
  let release!: () => void;
  const gate = new Promise<void>((done) => {
    release = done;
  });
  await page.route('**/api/voice/demo/intent', async (r) => {
    await gate;
    await r.fulfill({ json: { intent: 'dispatch' } }).catch(() => {});
  });
  await page.goto('/');
  await page.getByRole('combobox').selectOption('choices');
  await page.getByRole('button', { name: 'Answer call' }).click();
  await page.getByRole('button', { name: 'Where are you?' }).click();
  await page.getByRole('button', { name: /Radio ·/ }).click();
  await page.getByRole('combobox').selectOption('live');
  await page.getByRole('button', { name: /Talk ·/ }).click();
  await expect(
    page.getByRole('button', { name: 'Stop & transmit' }),
  ).toBeVisible();
  await page.waitForTimeout(500);
  const pending = page.waitForRequest('**/api/voice/demo/intent');
  await page.getByRole('button', { name: 'Stop & transmit' }).click();
  await pending;
  await page.getByRole('combobox').selectOption('choices');
  release();
  await expect(page.getByRole('log')).toBeEmpty();
  await expect(
    page.getByRole('button', { name: 'Dispatch F-06' }),
  ).toBeEnabled();
});
