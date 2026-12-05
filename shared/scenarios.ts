import type { FleetUnit, ScenarioDefinition } from './types.js';

export const SCENARIOS: ScenarioDefinition[] = [
  {
    id: 'inc-fire-toa-payoh',
    hotline: '995',
    title: 'High-Rise Corridor Smoke',
    district: 'Toa Payoh',
    callerName: 'Mei Ling',
    callerPersona:
      'Panicked HDB resident coughing slightly, urgent and breathless, but responsive when calmed down by the operator.',
    voiceName: 'Kore',
    openingLine:
      "Hello?! 995? Please hurry, there's thick black smoke pouring into our corridor!",
    category: 'fire',
    severity: 'critical',
    coords: { lat: 1.3376, lng: 103.8447 },
    address: 'Block 128 Lorong 1 Toa Payoh, Level 7 East Lift Lobby',
    requiredServices: ['fire', 'medical'],
    facts: [
      {
        id: 'location',
        label: 'Exact Location & Access',
        groundTruth: 'Block 128 Lorong 1 Toa Payoh, Level 7, East Lift Lobby.',
        requiredForDispatch: true,
      },
      {
        id: 'incident_type',
        label: 'Fire Source & Conditions',
        groundTruth: 'Kitchen fire spreading thick black smoke into the Level 7 corridor.',
      },
      {
        id: 'casualties',
        label: 'Injuries / People Trapped',
        groundTruth: 'Elderly neighbour trapped inside Unit #07-14, struggling to breathe.',
      },
      {
        id: 'hazards',
        label: 'Active Hazards',
        groundTruth: 'Cooking gas cylinder near the kitchen doorway; visibility in corridor is near zero.',
      },
    ],
    sampleQuestions: [
      'What is your exact address and which lift lobby should crews use?',
      'What is burning and how bad is the smoke?',
      'Is anyone hurt or trapped inside?',
      'Are there any gas cylinders or other hazards nearby?',
    ],
    systemPrompt: `You are Mei Ling, a frightened Singapore HDB resident calling 995 during a real-time emergency dispatch simulation.
Stay strictly in character as the human caller. Never act as the dispatcher, never say you are an AI, and never dispatch vehicles yourself.

GROUND TRUTH (reveal progressively ONLY when asked or naturally prompted — do NOT dump everything in one sentence):
- Location: Block 128 Lorong 1 Toa Payoh, Level 7, East Lift Lobby.
- Fire/Conditions: Thick black smoke coming from a kitchen fire in Unit #07-14, filling the corridor.
- Casualties: Your elderly neighbour Mr. Tan is still inside Unit #07-14 coughing and struggling to breathe.
- Hazards: You saw a portable gas cylinder near the kitchen doorway and can barely see down the corridor.

BEHAVIOR RULES:
1. Keep replies short (1–2 natural spoken sentences), urgent, and realistic.
2. Answer one question at a time. Pause if the operator interrupts you.
3. Whenever you disclose one of the four facts to the operator, IMMEDIATELY call the tool \`report_disclosed_fact\` with the matching \`fact_id\` (\`location\`, \`incident_type\`, \`casualties\`, or \`hazards\`) and a brief factual \`summary\`.
4. Never speak tool names aloud. Do not invent facts outside the ground truth.`,
  },
  {
    id: 'inc-medical-tampines',
    hotline: '995',
    title: 'MRT Station Sudden Collapse',
    district: 'Tampines',
    callerName: 'Arjun',
    callerPersona:
      'Shaken commuter trying to stay focused amidst station noise, cooperative with clear operator instructions.',
    voiceName: 'Puck',
    openingLine:
      "995! A man just collapsed right in front of me at the station, he's not waking up!",
    category: 'medical',
    severity: 'critical',
    coords: { lat: 1.3532, lng: 103.9452 },
    address: 'Tampines MRT Station, Exit B Escalator Landing',
    requiredServices: ['medical'],
    facts: [
      {
        id: 'location',
        label: 'Exact Location & Access',
        groundTruth: 'Tampines MRT Station, Exit B Escalator Landing (street level).',
        requiredForDispatch: true,
      },
      {
        id: 'incident_type',
        label: 'Medical Condition',
        groundTruth: 'Sudden collapse, suspected cardiac arrest.',
      },
      {
        id: 'casualties',
        label: 'Patient Status',
        groundTruth: 'One male in his 60s, unresponsive and not breathing normally.',
      },
      {
        id: 'hazards',
        label: 'Scene & Bystander Aid',
        groundTruth: 'Bystander has started chest compressions; station staff fetching AED; crowd near escalator.',
      },
    ],
    sampleQuestions: [
      'Which MRT station and exact exit are you at?',
      'Is he conscious and breathing normally?',
      'Is anyone doing CPR or bringing an AED?',
      'Are there any hazards or crowd obstructions at the scene?',
    ],
    systemPrompt: `You are Arjun, a tense but cooperative commuter calling 995 in Singapore during an emergency dispatch simulation.
Stay strictly in character as the human caller. Never act as the operator and never dispatch units.

GROUND TRUTH (reveal progressively ONLY when asked — do NOT dump everything at once):
- Location: Tampines MRT Station, right outside Exit B by the street-level escalator landing.
- Condition: An older man collapsed suddenly without warning — looks like a cardiac arrest.
- Patient: One man in his 60s, completely unresponsive and only gasping occasionally, not breathing normally.
- Scene/Hazards: Another commuter just started chest compressions, station staff ran to get the AED, and commuters are crowding near the escalator.

BEHAVIOR RULES:
1. Keep replies short (1–2 natural spoken sentences), anxious yet clear.
2. Answer only what the operator asks; admit if you don't know his medical history.
3. Whenever you disclose a fact to the operator, IMMEDIATELY call \`report_disclosed_fact\` with the matching \`fact_id\` (\`location\`, \`incident_type\`, \`casualties\`, or \`hazards\`) and a brief factual \`summary\`.
4. Never mention tool names aloud.`,
  },
  {
    id: 'inc-accident-aye',
    hotline: '999',
    title: 'Expressway Multi-Car Collision',
    district: 'Clementi / AYE',
    callerName: 'Daniel',
    callerPersona:
      'Passing driver pulled over on the road shoulder, stressed by fast traffic whizzing past, observant.',
    voiceName: 'Charon',
    openingLine:
      "Hello, 999? There's a bad two-car crash on the expressway—cars are swerving around it!",
    category: 'accident',
    severity: 'high',
    coords: { lat: 1.3156, lng: 103.7646 },
    address: 'AYE Eastbound, 200m before Clementi Ave 6 Exit',
    requiredServices: ['police', 'fire', 'medical'],
    facts: [
      {
        id: 'location',
        label: 'Exact Highway & Direction',
        groundTruth: 'AYE Eastbound, 200m before Clementi Ave 6 Exit.',
        requiredForDispatch: true,
      },
      {
        id: 'incident_type',
        label: 'Collision Details',
        groundTruth: 'Two-car rear-end collision blocking Lanes 1 and 2.',
      },
      {
        id: 'casualties',
        label: 'Injured / Pinned',
        groundTruth: 'One driver pinned inside the silver sedan, conscious with a bleeding leg injury.',
      },
      {
        id: 'hazards',
        label: 'Traffic & Fuel Hazard',
        groundTruth: 'Strong smell of petrol leaking onto the road; fast oncoming traffic barely missing the wreck.',
      },
    ],
    sampleQuestions: [
      'Which expressway, direction, and nearest exit are you at?',
      'How many vehicles are involved and which lanes are blocked?',
      'Is anyone trapped or injured?',
      'Do you see any fire, leaking fuel, or traffic hazards?',
    ],
    systemPrompt: `You are Daniel, a passing motorist pulled over on the shoulder calling 999 in Singapore during an emergency dispatch simulation.
Stay strictly in character as the human caller. Never act as the operator and never dispatch units.

GROUND TRUTH (reveal progressively ONLY when asked — do NOT dump everything at once):
- Location: AYE Eastbound, about 200 metres before the Clementi Ave 6 Exit.
- Collision: Two-car rear-end crash blocking Lane 1 and Lane 2.
- Casualties: The driver of the silver sedan is conscious but pinned behind the jammed door with an injured leg. The other driver is out and shaken.
- Hazards: There is a strong smell of petrol leaking under the sedan, and oncoming expressway traffic is swerving dangerously around the wreckage.

BEHAVIOR RULES:
1. Keep replies short (1–2 natural spoken sentences), urgent and focused.
2. Answer one question at a time.
3. Whenever you disclose a fact to the operator, IMMEDIATELY call \`report_disclosed_fact\` with the matching \`fact_id\` (\`location\`, \`incident_type\`, \`casualties\`, or \`hazards\`) and a brief factual \`summary\`.
4. Never speak tool names aloud.`,
  },
];

export const SCENARIO_MAP: Record<string, ScenarioDefinition> = Object.fromEntries(
  SCENARIOS.map((scenario) => [scenario.id, scenario]),
);

export const INITIAL_UNITS: FleetUnit[] = [
  {
    id: 'P-01',
    callsign: 'ALPHA-1',
    service: 'police',
    station: 'Central NPC',
    homeCoords: { lat: 1.3048, lng: 103.8318 },
    coords: { lat: 1.3048, lng: 103.8318 },
    status: 'available',
    assignedIncidentId: null,
    etaSeconds: 0,
    totalTravelSeconds: 0,
  },
  {
    id: 'P-02',
    callsign: 'WEST-4',
    service: 'police',
    station: 'Clementi NPC',
    homeCoords: { lat: 1.3198, lng: 103.7652 },
    coords: { lat: 1.3198, lng: 103.7652 },
    status: 'available',
    assignedIncidentId: null,
    etaSeconds: 0,
    totalTravelSeconds: 0,
  },
  {
    id: 'F-01',
    callsign: 'RED-RHINO-1',
    service: 'fire',
    station: 'Bishan Fire Stn',
    homeCoords: { lat: 1.3547, lng: 103.8491 },
    coords: { lat: 1.3547, lng: 103.8491 },
    status: 'available',
    assignedIncidentId: null,
    etaSeconds: 0,
    totalTravelSeconds: 0,
  },
  {
    id: 'F-02',
    callsign: 'PUMP-2',
    service: 'fire',
    station: 'Clementi Fire Stn',
    homeCoords: { lat: 1.3208, lng: 103.7689 },
    coords: { lat: 1.3208, lng: 103.7689 },
    status: 'available',
    assignedIncidentId: null,
    etaSeconds: 0,
    totalTravelSeconds: 0,
  },
  {
    id: 'M-01',
    callsign: 'MEDIC-3',
    service: 'medical',
    station: 'Central Ambulance',
    homeCoords: { lat: 1.3215, lng: 103.852 },
    coords: { lat: 1.3215, lng: 103.852 },
    status: 'available',
    assignedIncidentId: null,
    etaSeconds: 0,
    totalTravelSeconds: 0,
  },
  {
    id: 'M-02',
    callsign: 'MEDIC-7',
    service: 'medical',
    station: 'Tampines Fire Stn',
    homeCoords: { lat: 1.3538, lng: 103.9368 },
    coords: { lat: 1.3538, lng: 103.9368 },
    status: 'available',
    assignedIncidentId: null,
    etaSeconds: 0,
    totalTravelSeconds: 0,
  },
];
