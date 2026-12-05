import { createServer } from 'node:http';
import { once } from 'node:events';
import { expect, it } from 'vitest';
import { voiceGateway } from '../server/voice.mjs';

it('advertises offline training and refuses to mint a live credential', async () => {
  const server = createServer(voiceGateway()).listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const url = 'http://127.0.0.1:' + server.address().port;
    expect(await (await fetch(url + '/api/voice/status')).json()).toEqual({ mode: 'scripted' });
    expect((await fetch(url + '/api/voice/session', { method: 'POST' })).status).toBe(503);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
