import type { IncidentScenario, UnitDefinition } from '../simulation/types';

// Fixture positions were projected with the map’s positionAt() helper.
const fireLocation = { label: 'Toa Payoh · Maple Court', position: { x: 556.666666666672, y: 339.64285714285705 } };
const medicalLocation = { label: 'Tampines · East Junction concourse', position: { x: 767.1111111111234, y: 274.64285714285705 } };
const trafficLocation = { label: 'Paya Lebar · Fern Link', position: { x: 651.3333333333549, y: 383.9285714285712 } };
const crimeLocation = { label: 'Queenstown · Willow Court', position: { x: 461.7777777777911, y: 484.2857142857141 } };
const rescueLocation = { label: 'Bishan · Orchard Fern Residences', position: { x: 553.3333333333543, y: 278.57142857142804 } };
const publicSafetyLocation = { label: 'Jurong East · Lantern Market', position: { x: 317.3333333333517, y: 346.07142857142856 } };

export const defaultScenarios: readonly IncidentScenario[] = [
  {
    id: 'toa-payoh-fire', channel: 995,
    truth: {
      kind: 'fire', severity: 4, priority: 'high',
      location: fireLocation,
      hiddenFacts: [{ id: 'ignition', text: 'The fire started in a kitchen. Two occupants are still inside.' }],
      requiredResources: [{ type: 'fire', count: 1 }, { type: 'ambulance', count: 1 }],
      resolution: { deadlineMs: 180000, workMs: 9000 },
    },
    caller: {
      name: 'Nur Aina', personality: 'Worried neighbour',
      opening: 'There’s smoke coming out into the corridor.',
      locationReport: { factId: 'location', location: fireLocation },
      facts: [
        { id: 'location', text: 'Maple Court in Toa Payoh, east lobby.' },
        { id: 'smoke', text: 'Smoke is spreading into the corridor.' },
        { id: 'breathing', text: 'A neighbour is struggling to breathe.' },
      ],
    },
    questions: [
      { factId: 'location', prompt: 'Where are you?' },
      { factId: 'smoke', prompt: 'What can you see?' },
      { factId: 'breathing', prompt: 'Is anyone having trouble breathing?' },
    ],
    essentialFactIds: ['location', 'smoke', 'breathing'],
  },
  {
    id: 'tampines-collapse', channel: 995,
    truth: {
      kind: 'medical', severity: 3, priority: 'high',
      location: medicalLocation,
      hiddenFacts: [{ id: 'diagnosis', text: 'The passenger has a cardiac arrhythmia.' }],
      requiredResources: [{ type: 'ambulance', count: 1 }],
      resolution: { deadlineMs: 165000, workMs: 7000 },
    },
    caller: {
      name: 'Dev Shah', personality: 'Station attendant',
      opening: 'A passenger just fell near the exit.',
      locationReport: { factId: 'location', location: medicalLocation },
      facts: [
        { id: 'location', text: 'East Junction in Tampines, beside the fare gates.' },
        { id: 'condition', text: 'The passenger is awake but too weak to stand.' },
      ],
    },
    questions: [
      { factId: 'location', prompt: 'Which station and entrance?' },
      { factId: 'condition', prompt: 'How is the passenger now?' },
    ],
    essentialFactIds: ['location', 'condition'],
  },
  {
    id: 'paya-lebar-collision', channel: 999,
    truth: {
      kind: 'traffic_accident', severity: 3, priority: 'high',
      location: trafficLocation,
      hiddenFacts: [{ id: 'cause', text: 'One driver missed a traffic signal.' }],
      requiredResources: [{ type: 'traffic_police', count: 1 }, { type: 'ambulance', count: 1 }],
      resolution: { deadlineMs: 180000, workMs: 8000 },
    },
    caller: {
      name: 'Marcus Lim', personality: 'Passing cyclist',
      opening: 'Two cars just collided near me.',
      locationReport: { factId: 'location', location: trafficLocation },
      facts: [
        { id: 'location', text: 'Fern Link in Paya Lebar, near the crossing.' },
        { id: 'injury', text: 'One driver seems injured and is still in the car.' },
      ],
    },
    questions: [
      { factId: 'location', prompt: 'Where did the collision happen?' },
      { factId: 'injury', prompt: 'Is anyone hurt?' },
    ],
    essentialFactIds: ['location', 'injury'],
  },
  {
    id: 'queenstown-break-in', channel: 999,
    truth: {
      kind: 'crime', severity: 2, priority: 'normal',
      location: crimeLocation,
      hiddenFacts: [{ id: 'suspect', text: 'The person has already left through the rear exit.' }],
      requiredResources: [{ type: 'police', count: 1 }],
      resolution: { deadlineMs: 165000, workMs: 8000 },
    },
    caller: {
      name: 'Sarah Tan', personality: 'Shopkeeper',
      opening: 'I heard glass break in the shop next door.',
      locationReport: { factId: 'location', location: crimeLocation },
      facts: [
        { id: 'location', text: 'Willow Court, Queenstown, beside the loading bay.' },
        { id: 'sighting', text: 'I saw someone inside after closing.' },
      ],
    },
    questions: [
      { factId: 'location', prompt: 'Where is the shop?' },
      { factId: 'sighting', prompt: 'Did you see anyone?' },
    ],
    essentialFactIds: ['location', 'sighting'],
  },
  {
    id: 'bishan-lift-rescue', channel: 995,
    truth: {
      kind: 'rescue', severity: 3, priority: 'high',
      location: rescueLocation,
      hiddenFacts: [{ id: 'fault', text: 'A power fault stopped the lift between floors.' }],
      requiredResources: [{ type: 'rescue', count: 1 }, { type: 'red_rhino', count: 1 }],
      resolution: { deadlineMs: 180000, workMs: 11000 },
    },
    caller: {
      name: 'Adam Lee', personality: 'Building concierge',
      opening: 'Two residents are stuck in the lift.',
      locationReport: { factId: 'location', location: rescueLocation },
      facts: [
        { id: 'location', text: 'Orchard Fern Residences in Bishan, block B.' },
        { id: 'occupants', text: 'Both residents are talking to me through the intercom.' },
      ],
    },
    questions: [
      { factId: 'location', prompt: 'Which building and block?' },
      { factId: 'occupants', prompt: 'Can you speak to the people inside?' },
    ],
    essentialFactIds: ['location', 'occupants'],
  },
  {
    id: 'jurong-disturbance', channel: 999,
    truth: {
      kind: 'public_safety', severity: 2, priority: 'normal',
      location: publicSafetyLocation,
      hiddenFacts: [{ id: 'cause', text: 'The disturbance began over a misplaced order.' }],
      requiredResources: [{ type: 'police', count: 1 }],
      resolution: { deadlineMs: 165000, workMs: 8000 },
    },
    caller: {
      name: 'Mei Tan', personality: 'Market supervisor',
      opening: 'An argument has stopped service in part of the food hall.',
      locationReport: { factId: 'location', location: publicSafetyLocation },
      facts: [
        { id: 'location', text: 'Lantern Market in Jurong East, west entrance.' },
        { id: 'situation', text: 'Two people are arguing and blocking the central aisle.' },
      ],
    },
    questions: [
      { factId: 'location', prompt: 'Where should the officers meet you?' },
      { factId: 'situation', prompt: 'What is happening now?' },
    ],
    essentialFactIds: ['location', 'situation'],
  },
];

export const defaultFleet: readonly UnitDefinition[] = [
  // West SPF Division HQ (2 units)
  { id: 'P-12', type: 'police', base: 'West SPF HQ', position: { x: 267.5555555555636, y: 261.78571428571405 }, speed: 21 },
  { id: 'P-18', type: 'police', base: 'West SPF HQ', position: { x: 267.5555555555636, y: 261.78571428571405 }, speed: 21 },
  // Harbour SPF Division HQ (2 units)
  { id: 'P-24', type: 'police', base: 'Harbour SPF HQ', position: { x: 548.8888888888887, y: 507.8571428571425 }, speed: 21 },
  { id: 'T-07', type: 'traffic_police', base: 'Harbour SPF HQ', position: { x: 548.8888888888887, y: 507.8571428571425 }, speed: 22 },
  // Central SCDF HQ (3 units)
  { id: 'F-06', type: 'fire', base: 'Central SCDF HQ', position: { x: 470.00000000000205, y: 384.6428571428568 }, speed: 17 },
  { id: 'S-05', type: 'rescue', base: 'Central SCDF HQ', position: { x: 470.00000000000205, y: 384.6428571428568 }, speed: 18 },
  { id: 'M-04', type: 'ambulance', base: 'Central SCDF HQ', position: { x: 470.00000000000205, y: 384.6428571428568 }, speed: 21 },
  // North SCDF Station (2 units)
  { id: 'R-04', type: 'red_rhino', base: 'North SCDF HQ', position: { x: 532.2222222222372, y: 196.0714285714284 }, speed: 20 },
  { id: 'M-03', type: 'ambulance', base: 'North SCDF HQ', position: { x: 460.4444444444451, y: 168.21428571428544 }, speed: 21 },
  // East Combined HQ (2 units)
  { id: 'T-02', type: 'traffic_police', base: 'East Combined HQ', position: { x: 707.3333333333507, y: 346.78571428571416 }, speed: 22 },
  { id: 'M-08', type: 'ambulance', base: 'East Combined HQ', position: { x: 707.3333333333507, y: 346.78571428571416 }, speed: 21 },
];

export const defaultSchedule = [
  { atMs: 0, scenarioId: 'toa-payoh-fire' },
  { atMs: 55000, scenarioId: 'tampines-collapse' },
  { atMs: 115000, scenarioId: 'paya-lebar-collision' },
] as const;
