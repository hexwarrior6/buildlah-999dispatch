import { createServer } from 'node:http';
import { voiceGateway } from './voice.mjs';

createServer(voiceGateway()).listen(5174, '127.0.0.1', () => {
  console.log('Offline voice gateway listening on http://127.0.0.1:5174');
});
