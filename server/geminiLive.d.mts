export function attachGeminiLiveUpgrade(
  httpServer: { on(event: string, listener: (...args: never[]) => void): unknown } | null | undefined,
  env?: Record<string, string | undefined>,
  options?: { path?: string },
): unknown;
