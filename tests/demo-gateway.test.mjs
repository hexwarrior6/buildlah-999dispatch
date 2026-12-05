import { once } from 'node:events';
import { createServer } from 'node:http';
import { expect, it, vi } from 'vitest';
import { demoGateway } from '../server/demo.mjs';

it('relays only bounded local requests, transcribes clips and caches authored speech', async () => {
  const provider = vi.fn(async (url, init) => {
    expect(init.headers['xi-api-key']).toBe('test-only');
    if (url.endsWith('speech-to-text')) {
      expect(init.body.get('model_id')).toBe('scribe_v2');
      expect(init.body.get('file').size).toBe(4);
      return Response.json({ text: 'Which entrance?' });
    }
    expect(JSON.parse(init.body)).toMatchObject({model_id: 'eleven_v4_turbo', text: expect.stringMatching(/^\[hesitates\].*east lobby/)});
    return new Response(new Uint8Array([1, 2, 3]));
  });
  const server = createServer(
    demoGateway(
      { ELEVENLABS_API_KEY: 'test-only', ELEVENLABS_AGENT_ID: 'test' },
      provider,
    ),
  ).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port + '/api/voice/demo/';
  const post = (path, body, headers = {}) =>
    fetch(base + path, { method: 'POST', body, headers });
  try {
    expect(
      (await post('clip', '{}', { origin: 'https://unrelated.example' }))
        .status,
    ).toBe(403);
    expect(
      (await post('clip', JSON.stringify({ line: 'constructor' }))).status,
    ).toBe(400);
    expect((await post('intent', 'x'.repeat(8200))).status).toBe(413);
    const result = await post('transcribe', new Uint8Array(4), {
      'content-type': 'audio/webm;codecs=opus',
    });
    expect(await result.json()).toEqual({ text: 'Which entrance?' });
    for (let i = 0; i < 2; i++)
      expect(
        (await post('clip', '{"line":"location"}')).headers.get('content-type'),
      ).toBe('audio/mpeg');
    expect(provider).toHaveBeenCalledTimes(2);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

it('supports Gemini voice provider for status, caller-session, transcribe, intent, and clip fallback', async () => {
  const generateContent = vi.fn(async ({ contents }) => {
    const parts = contents[0].parts;
    if (parts.some((p) => p.inlineData)) {
      return { text: 'Send both crews to Maple Court east lobby, neighbour struggling to breathe.' };
    }
    return { text: 'dispatch_medical' };
  });
  const createGeminiClient = vi.fn(() => ({
    models: { generateContent },
  }));

  const server = createServer(
    demoGateway(
      {
        GEMINI_API_KEY: 'test-gemini-key',
        VOICE_PROVIDER: 'gemini',
      },
      fetch,
      createGeminiClient,
    ),
  ).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port + '/api/voice/demo/';
  const post = (path, body, headers = {}) =>
    fetch(base + path, { method: 'POST', body, headers });

  try {
    const status = await (await fetch(base + 'status')).json();
    expect(status).toMatchObject({
      live: true,
      provider: 'gemini',
      availableProviders: ['gemini'],
    });

    const session = await (await post('caller-session', '{}')).json();
    expect(session).toMatchObject({
      provider: 'gemini',
      wsPath: '/api/voice/demo/gemini-live',
    });

    const transcript = await (
      await post('transcribe', new Uint8Array(8), {
        'content-type': 'audio/webm;codecs=opus',
      })
    ).json();
    expect(transcript.text).toContain('Maple Court');

    const intent = await (
      await post(
        'intent',
        JSON.stringify({
          channel: 'crew',
          text: transcript.text,
          history: '',
        }),
      )
    ).json();
    expect(intent).toEqual({ intent: 'dispatch_medical' });

    const clip = await post('clip', JSON.stringify({ line: 'rolling' }));
    expect(clip.status).toBe(204);
    expect(createGeminiClient).toHaveBeenCalledWith('test-gemini-key');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

it('switches cleanly between configured providers via VOICE_PROVIDER and allows same-origin production hosts', async () => {
  const server = createServer(
    demoGateway({
      NODE_ENV: 'production',
      GEMINI_API_KEY: 'gem-key',
      ELEVENLABS_API_KEY: 'el-key',
      ELEVENLABS_AGENT_ID: 'el-agent',
      VOICE_PROVIDER: 'elevenlabs',
    }),
  ).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port + '/api/voice/demo/';

  try {
    const status = await (await fetch(base + 'status')).json();
    expect(status).toMatchObject({
      live: true,
      provider: 'elevenlabs',
      availableProviders: ['gemini', 'elevenlabs'],
    });

    const override = await (await fetch(base + 'status?provider=gemini')).json();
    expect(override).toMatchObject({
      live: true,
      provider: 'gemini',
    });

    const crossSite = await fetch(base + 'status', {
      headers: { 'sec-fetch-site': 'cross-site' },
    });
    expect(crossSite.status).toBe(403);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
