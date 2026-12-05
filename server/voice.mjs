// A provider issues short-lived credentials. The offline gateway never contacts an external service.
export function voiceGateway(provider) {
  return async (request, response) => {
    function json(status, value) {
      response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify(value));
    }
    if (request.url === '/api/voice/status' && request.method === 'GET') {
      return json(200, { mode: provider ? 'live' : 'scripted' });
    }
    if (request.url !== '/api/voice/session') return json(404, { error: 'not_found' });
    if (request.method !== 'POST') return json(405, { error: 'method_not_allowed' });
    if (!provider) return json(503, { error: 'voice_provider_unconfigured' });
    try {
      const { token, expiresAt } = await provider.issueSession();
      return json(200, { token, expiresAt });
    } catch {
      return json(502, { error: 'voice_provider_unavailable' });
    }
  };
}
