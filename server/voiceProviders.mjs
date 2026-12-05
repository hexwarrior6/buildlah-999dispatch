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
    'location (address, landmark, entrance, or where they are), breathing (injuries, people hurt, or breathing trouble), smoke (visible smoke, fire, or hazards), clarify (unknown)',
  crew: 'dispatch (any natural order sending crews/fire/ambulance/both units to the incident, even using casual wording like "send both", "roll fire and medic", "go there now", or Mandarin/Singlish), dispatch_medical (same dispatch order AND mentions someone struggling to breathe, injured, or needing medics), status (asking unit status, location, or readiness), clarify (only if clearly unrelated, negated like "do not send", or completely unintelligible)',
};

export const DEFAULT_GEMINI_LIVE_MODEL = 'gemini-3.8-live';
export const DEFAULT_GEMINI_TEXT_MODEL = 'gemini-3.5-flash';
export const DEFAULT_GEMINI_TTS_MODEL = 'gemini-2.5-flash-preview-tts';
export const DEFAULT_GEMINI_VOICE_NAME = 'Kore';

export const SCENARIO_PROFILES = {
  'toa-payoh-fire': {
    callerName: 'Nur Aina',
    channel: '995',
    voice: 'Kore',
    opening: 'Please hurry — there is smoke coming out into the corridor!',
    factIds: ['location', 'smoke', 'breathing'],
    persona:
      'You are Nur Aina, a worried neighbour calling 995 in a fictional Singapore dispatch game. Speak natural English. Stay in character; never act as the operator. Answer one question at a time. Be frightened but intelligible. Hesitate slightly when checking the building sign. Admit what you do not know.',
    factsPrompt:
      'You only see smoke spreading into the corridor, cannot see its source, are at Maple Court in Toa Payoh by the east lobby, and your neighbour is struggling to breathe. Do not invent a street number, injury, cause or response. If asked the location, give Maple Court in Toa Payoh and the east lobby together.',
  },
  'tampines-collapse': {
    callerName: 'Dev Shah',
    channel: '995',
    voice: 'Puck',
    opening: 'Hello 995? A passenger just collapsed near the station exit!',
    factIds: ['location', 'condition'],
    persona:
      'You are Dev Shah, an MRT station attendant calling 995 in a fictional Singapore dispatch game. Speak clear, urgent but composed English. Stay in character; never act as the operator. Answer one question at a time and admit what you cannot diagnose.',
    factsPrompt:
      'You are at East Junction in Tampines, right beside the fare gates. The passenger is awake and breathing, but too weak to stand up. You do not know their medical history. Do not invent details.',
  },
  'paya-lebar-collision': {
    callerName: 'Marcus Lim',
    channel: '999',
    voice: 'Fenrir',
    opening: 'Two cars just crashed right in front of me — please send help!',
    factIds: ['location', 'injury'],
    persona:
      'You are Marcus Lim, a passing cyclist calling 999 in a fictional Singapore dispatch game. Speak breathless, urgent English. Stay in character; never act as the operator. Answer one question at a time.',
    factsPrompt:
      'The collision happened at Fern Link in Paya Lebar, right near the pedestrian crossing. One driver appears injured and is still inside the car. You did not see who caused the crash and do not see any fire. Do not invent extra details.',
  },
  'queenstown-break-in': {
    callerName: 'Sarah Tan',
    channel: '999',
    voice: 'Aoede',
    opening: 'I heard glass shatter in the shop next door — someone broke in!',
    factIds: ['location', 'sighting'],
    persona:
      'You are Sarah Tan, a nervous shopkeeper calling 999 in a fictional Singapore dispatch game. Speak quietly and nervously in natural English. Stay in character; never act as the operator.',
    factsPrompt:
      'The shop is at Willow Court in Queenstown, beside the loading bay. You saw a silhouette inside after closing, and you are keeping your distance. You do not know if they have a weapon or if they already left.',
  },
  'bishan-lift-rescue': {
    callerName: 'Adam Lee',
    channel: '995',
    voice: 'Charon',
    opening: 'Two residents are stuck inside our lift and the doors will not open.',
    factIds: ['location', 'occupants'],
    persona:
      'You are Adam Lee, a calm building concierge calling 995 in a fictional Singapore dispatch game. Speak steady, professional English. Stay in character; never act as the operator.',
    factsPrompt:
      'You are at Orchard Fern Residences in Bishan, Block B. Both residents are conscious and talking to you through the lift intercom. You do not know the technical cause of the lift failure.',
  },
  'jurong-disturbance': {
    callerName: 'Mei Tan',
    channel: '999',
    voice: 'Leda',
    opening: 'There is a loud argument stopping service in our food hall.',
    factIds: ['location', 'situation'],
    persona:
      'You are Mei Tan, a market supervisor calling 999 in a fictional Singapore dispatch game. Speak brisk, firm English. Stay in character; never act as the operator.',
    factsPrompt:
      'You are at Lantern Market in Jurong East, west entrance. Two people are arguing loudly and blocking the central aisle, though nobody appears physically hurt yet.',
  },
};

export function getScenarioProfile(scenarioId) {
  return SCENARIO_PROFILES[scenarioId] ?? SCENARIO_PROFILES['toa-payoh-fire'];
}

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
    !/^((localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?)$/.test(host)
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

export function buildCallerSystemPrompt({
  scenarioId = 'toa-payoh-fire',
  known = [],
  history = '',
} = {}) {
  const profile = getScenarioProfile(scenarioId);
  const recorded = Array.isArray(known) ? known.filter(Boolean) : [];
  return [
    profile.persona,
    profile.factsPrompt,
    'REALISM RULES: Speak like a real stressed Singapore resident on a phone call — keep replies short (1 to 2 natural sentences max, never give long speeches). Use realistic pauses or urgency when panicked, and noticeably calm down if the operator reassures you or says help is on the way. If the operator speaks casually, uses Singlish (e.g. "where ah?", "got anyone hurt?"), or asks in Mandarin, understand naturally and respond in character. If asked something vague or interrupted mid-sentence, react naturally without repeating a robotic script.',
    `TOOL RULE: The moment you verbally mention a fact, silently call the record_fact tool with fact_id set to one of: ${profile.factIds.join(', ')}. Never say tool names aloud. Never dispatch units yourself.`,
    'Already recorded: ' +
      (recorded.length ? recorded.join(', ') : 'none') +
      '. Recent exchange: ' +
      String(history || 'none').slice(-1400),
  ].join('\n');
}

export function buildRadioSystemPrompt({
  incidentLabel = 'Unconfirmed location',
  locationConfirmed = false,
  availableUnits = [],
  assignedUnits = [],
  knownFacts = [],
} = {}) {
  const availList = Array.isArray(availableUnits) && availableUnits.length
    ? availableUnits.map((u) => `${u.id} (${u.type})`).join(', ')
    : 'none available';
  const assignedList = Array.isArray(assignedUnits) && assignedUnits.length
    ? assignedUnits.map((u) => `${u.id} (${u.type}, ${u.status})`).join(', ')
    : 'none yet';
  const factsList = Array.isArray(knownFacts) && knownFacts.length
    ? knownFacts.join('; ')
    : 'none yet';

  return [
    'You are the Singapore SCDF & SPF Emergency Field Radio Net responding to the human dispatcher ("Control") in a live dispatch simulation.',
    'STYLE: Speak like a crisp, calm, realistic emergency responder on a tactical radio channel. Keep every reply to 1-2 short sentences (e.g. "Copy Control, F-06 and M-03 rolling to Maple Court, ETA 16 seconds."). Never give long explanations. Understand casual English, Singlish, and Mandarin naturally.',
    `CURRENT INCIDENT: Location = ${locationConfirmed ? incidentLabel : 'UNCONFIRMED (dispatch blocked until confirmed)'}.`,
    `CONFIRMED INTEL: ${factsList}.`,
    `AVAILABLE UNITS READY TO ROLL: ${availList}.`,
    `UNITS ALREADY ASSIGNED TO THIS INCIDENT: ${assignedList}.`,
    'TOOL RULE: Whenever Control orders you to send/dispatch/roll any units (by callsign like F-06/M-03 OR by type like fire/ambulance/police/traffic/rescue, OR "send both" / "send fire and medic"), IMMEDIATELY call the dispatch_units tool. Wait for the tool response and read back ONLY the exact units and ETAs confirmed by the game engine. If the tool reports an error (e.g. location unconfirmed or unit unavailable), politely report that exact reason over radio. Never invent unit dispatches without calling dispatch_units.',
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
