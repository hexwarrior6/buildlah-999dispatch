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
