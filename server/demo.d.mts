import type { IncomingMessage, Server, ServerResponse } from 'node:http';
export function demoGateway(
  env: Record<string, string | undefined>,
): (req: IncomingMessage, res: ServerResponse) => Promise<void>;
export function attachGeminiLiveUpgrade(
  httpServer: Server | null | undefined,
  env?: Record<string, string | undefined>,
  options?: { path?: string },
): unknown;
