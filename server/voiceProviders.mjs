export const ALLOWED_INTENT_LABELS = [
  'location',
  'breathing',
  'smoke',
  'dispatch',
  'dispatch_medical',
  'status',
];

export const DEMO_INTENTS = {
  caller:
    'location (address, landmark or entrance), breathing (injuries or people), smoke (visible conditions), clarify (unknown)',
  crew: 'dispatch (explicitly order the paired F-06 and M-03 response group to the current incident at Maple Court east lobby), dispatch_medical (same explicit order AND the operator relays a person struggling to breathe in this transmission), status (query only), clarify (anything else, including negation, conflicting destination, a single-unit order or uncertain intent)',
};

export const DEFAULT_GEMINI_LIVE_MODEL = 'gemini-3.8-live';
export const DEFAULT_GEMINI_TEXT_MODEL = 'gemini-2.5-flash';
export const DEFAULT_GEMINI_VOICE_NAME = 'Kore';

export function resolveVoiceConfig(env = {}, requestedProvider) {
  const availableProviders = [];
  if (env.GEMINI_API_KEY) availableProviders.push('gemini');
  if (env.ELEVENLABS_API_KEY && env.ELEVENLABS_AGENT_ID) {
    availableProviders.push('elevenlabs');
  }

  const preferred = String(
    requestedProvider || env.VOICE_PROVIDER || 'auto',
  )
    .trim()
    .toLowerCase();

  let provider = null;
  if (preferred === 'none' || preferred === 'off' || preferred === 'scripted') {
    provider = null;
  } else if (preferred === 'auto' || !preferred) {
    provider = availableProviders[0] ?? null;
  } else if (availableProviders.includes(preferred)) {
    provider = preferred;
  }

  return {
    live: Boolean(provider),
    provider,
    availableProviders,
    model:
      provider === 'gemini'
        ? env.GEMINI_LIVE_MODEL || DEFAULT_GEMINI_LIVE_MODEL
        : undefined,
  };
}

export function isAllowedOrigin(headers, env = {}) {
  const host = headers.host || '';
  const allowRemote =
    env.NODE_ENV === 'production' ||
    env.ALLOW_REMOTE_HOST === 'true' ||
    Boolean(env.K_SERVICE);

  if (
    !allowRemote &&
    !/^((localhost|127\.0\.0\.1|\[::1\])(:\d+)?)$/.test(host)
  ) {
    return false;
  }

  if (
    headers.origin &&
    headers.origin !== 'http://' + host &&
    headers.origin !== 'https://' + host
  ) {
    return false;
  }

  if (headers['sec-fetch-site'] === 'cross-site') {
    return false;
  }

  return true;
}

export function buildCallerSystemPrompt({ known = [], history = '' } = {}) {
  const recorded = Array.isArray(known) ? known.filter(Boolean) : [];
  return [
    'You are Nur Aina, a worried neighbour calling 995 in a fictional Singapore dispatch game. Speak natural English. Stay in character; never act as the operator. Answer one question at a time. Be frightened but intelligible. Hesitate when checking the building sign. Admit what you do not know.',
    'You only see smoke spreading into the corridor, cannot see its source, are at Maple Court in Toa Payoh by the east lobby, and your neighbour is struggling to breathe. Do not invent a street number, injury, cause or response. If asked the location, give the building and entrance together.',
    'When you tell the operator a fact, silently call the record_fact tool with fact_id set to location, smoke, or breathing. Never speak tool names. Do not dispatch units.',
    'Already recorded: ' +
      (recorded.length ? recorded.join(', ') : 'none') +
      '. Recent exchange: ' +
      String(history || 'none').slice(-1400),
  ].join('\n');
}

export function normalizeIntentLabel(raw) {
  const label = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[`"'.!]/g, '')
    .split(/\s+/)[0];
  return ALLOWED_INTENT_LABELS.includes(label) ? label : 'clarify';
}
