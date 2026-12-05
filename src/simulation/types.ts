export type CallStatus = 'queued' | 'active' | 'held' | 'ended';
export type Position = { x: number; y: number };
type UnitType = 'police' | 'fire' | 'ambulance';
export type Channel = 999 | 995;
export type IncidentKind = 'fire' | 'medical' | 'traffic_accident' | 'crime' | 'rescue' | 'public_safety';
export type IncidentPhase =
  | 'incoming' | 'call_in_progress' | 'information_gathering'
  | 'dispatched' | 'responding' | 'on_scene' | 'resolved' | 'failed';
export type Severity = 1 | 2 | 3 | 4 | 5;
export type Priority = 'low' | 'normal' | 'high' | 'critical';
export type ResponseUnitType = UnitType | 'traffic_police' | 'red_rhino' | 'rescue';
export type Agency = 'SPF' | 'SCDF';
export type Location = { label: string; position: Position };
export type Fact = { id: string; text: string };
export type CallerQuestion = { factId: string; prompt: string };
export type ResourceRequirement = { type: ResponseUnitType; count: number };

export interface GroundTruth {
  kind: IncidentKind;
  location: Location;
  severity: Severity;
  priority: Priority;
  hiddenFacts: readonly Fact[];
  requiredResources: readonly ResourceRequirement[];
  resolution: { deadlineMs: number; workMs: number };
}

export interface CallerKnowledge {
  name: string;
  personality: string;
  opening: string;
  facts: readonly Fact[];
  locationReport?: { factId: string; location: Location };
}

export interface IncidentScenario {
  id: string;
  channel: Channel;
  truth: GroundTruth;
  caller: CallerKnowledge;
  questions?: readonly CallerQuestion[];
  essentialFactIds: readonly string[];
}

export interface UnitDefinition {
  id: string;
  type: ResponseUnitType;
  base: string;
  position: Position;
  speed: number; // local map coordinate units per game second
}

export type UnitView = UnitDefinition & { agency: Agency } & (
  | { status: 'available' }
  | { status: 'en_route'; incidentId: string; etaMs: number; destination: Position; remainingRoute: readonly Position[] }
  | { status: 'on_scene'; incidentId: string; etaMs: 0 }
);

export interface OperatorKnowledge {
  opening?: string;
  location?: Location;
  facts: readonly Fact[];
}

export interface IncidentView {
  id: string;
  scenarioId: string;
  channel: Channel;
  kind: IncidentKind;
  priority: Priority;
  callerName: string;
  callerPersonality: string;
  status: IncidentPhase;
  call: CallStatus;
  createdAtMs: number;
  deadlineAtMs: number;
  remainingMs: number;
  workProgress?: number;
  essentialFactCount: number;
  closedAtMs?: number;
  failureReason?: 'deadline' | 'shift_ended';
  knowledge: OperatorKnowledge;
  availableQuestions: readonly CallerQuestion[];
}

export const SIMULATION_SPEEDS = [0.25, 0.5, 1, 2, 4] as const;
export type SimulationSpeed = typeof SIMULATION_SPEEDS[number];

export interface WorldSnapshot {
  timeMs: number;
  speed: SimulationSpeed;
  phase: 'running' | 'paused' | 'finished';
  incidents: readonly IncidentView[];
  units: readonly UnitView[];
}

export type ErrorCode =
  | 'invalid_argument' | 'invalid_state' | 'unknown_incident' | 'unknown_scenario'
  | 'unknown_unit' | 'unit_unavailable' | 'location_unknown'
  | 'fact_unavailable' | 'score_pending';

export type Result<T = undefined> =
  | { ok: true; value: T }
  | { ok: false; error: { code: ErrorCode; message: string } };

export type IncidentAction =
  | { type: 'answer' | 'hold' | 'end' }
  | { type: 'reveal_fact'; factId: string };

export interface CallerSession {
  getKnowledge(): Result<CallerKnowledge>;
  revealFact(factId: string): Result<Fact>;
}

export type ScoreDimension =
  | 'responseTime' | 'dispatchAccuracy' | 'informationGathering'
  | 'resourceManagement' | 'resolution' | 'unhandled';

export type ScoreWeights = Record<ScoreDimension, number>;

export interface IncidentScore {
  incidentId: string;
  total: number;
  points: ScoreWeights;
}

export interface SessionScore {
  total: number;
  incidentScores: readonly IncidentScore[];
  resolved: number;
  failed: number;
  pending: number;
  unhandled: number;
}

export interface EngineOptions {
  seed?: number;
  scenarios?: readonly IncidentScenario[];
  units?: readonly UnitDefinition[];
  schedule?: readonly { atMs: number; scenarioId?: string }[];
  shiftDurationMs?: number;
  route?: (from: Position, to: Position) => readonly Position[];
  scoreWeights?: Partial<ScoreWeights>;
}
