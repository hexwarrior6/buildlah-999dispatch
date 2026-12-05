export type EmergencyService = 'police' | 'fire' | 'medical';
export type IncidentCategory = 'fire' | 'medical' | 'accident';
export type SeverityLevel = 'low' | 'medium' | 'high' | 'critical';
export type FactId = 'location' | 'incident_type' | 'casualties' | 'hazards';

export interface Coordinates {
  lat: number; // Real Singapore WGS84 latitude
  lng: number; // Real Singapore WGS84 longitude
}

export interface FactDefinition {
  id: FactId;
  label: string;
  groundTruth: string;
  requiredForDispatch?: boolean;
}

export interface ScenarioDefinition {
  id: string;
  hotline: '995' | '999';
  title: string;
  district: string;
  callerName: string;
  callerPersona: string;
  voiceName: 'Aoede' | 'Puck' | 'Charon' | 'Kore' | 'Fenrir';
  openingLine: string;
  category: IncidentCategory;
  severity: SeverityLevel;
  coords: Coordinates;
  address: string;
  requiredServices: EmergencyService[];
  facts: FactDefinition[];
  systemPrompt: string;
  sampleQuestions: string[];
}

export type IncidentStatus = 'ringing' | 'active' | 'on_hold' | 'resolved';

export interface DiscoveredFact {
  id: FactId;
  detail: string;
  discoveredAt: number;
  source: 'gemini_tool' | 'operator_manual' | 'transcript_fallback';
}

export interface IncidentEvaluation {
  score: number;
  grade: 'S' | 'A' | 'B' | 'C' | 'D';
  missingServices: EmergencyService[];
  extraServices: EmergencyService[];
  factsFound: number;
  factsTotal: number;
  feedback: string[];
}

export interface IncidentState {
  scenarioId: string;
  status: IncidentStatus;
  locationConfirmed: boolean;
  discoveredFacts: Partial<Record<FactId, DiscoveredFact>>;
  operatorCategory: IncidentCategory | null;
  operatorSeverity: SeverityLevel | null;
  dispatchedUnitIds: string[];
  answeredAt: number | null;
  resolvedAt: number | null;
  onSceneProgress: number; // 0..1 once at least one unit is on scene
  evaluation: IncidentEvaluation | null;
}

export type UnitStatus = 'available' | 'en_route' | 'on_scene';

export interface FleetUnit {
  id: string;
  callsign: string;
  service: EmergencyService;
  station: string;
  homeCoords: Coordinates;
  coords: Coordinates;
  status: UnitStatus;
  assignedIncidentId: string | null;
  etaSeconds: number;
  totalTravelSeconds: number;
}

export interface TranscriptEntry {
  id: string;
  incidentId: string;
  speaker: 'operator' | 'caller' | 'system';
  text: string;
  timestamp: number;
}

export interface GameState {
  elapsedSeconds: number;
  selectedIncidentId: string;
  incidents: Record<string, IncidentState>;
  units: Record<string, FleetUnit>;
  transcript: TranscriptEntry[];
  shiftEnded: boolean;
}

export interface EngineActionResult {
  state: GameState;
  ok: boolean;
  error?: string;
}
