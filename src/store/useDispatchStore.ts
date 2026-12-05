import { create } from 'zustand';
import {
  answerCall as engineAnswerCall,
  createInitialState,
  dispatchUnit as engineDispatchUnit,
  endShift as engineEndShift,
  holdCall as engineHoldCall,
  recordFact as engineRecordFact,
  resolveIncident as engineResolveIncident,
  selectIncident as engineSelectIncident,
  setAssessment as engineSetAssessment,
  tickSimulation,
} from '../../shared/engine';
import { SCENARIO_MAP } from '../../shared/scenarios';
import type {
  FactId,
  GameState,
  IncidentCategory,
  SeverityLevel,
  TranscriptEntry,
} from '../../shared/types';
import { GeminiLiveCallClient, type LiveConnectionStatus } from '../audio/liveClient';

interface DispatchStore {
  game: GameState;
  liveStatus: LiveConnectionStatus;
  liveDetail: string;
  geminiConfigured: boolean;
  geminiModel: string;
  muted: boolean;
  micLevel: number;
  callerSpeaking: boolean;
  banner: { kind: 'info' | 'error' | 'success'; text: string } | null;

  checkHealth: () => Promise<void>;
  selectIncident: (incidentId: string) => void;
  answerLiveCall: (incidentId: string) => Promise<void>;
  answerRehearsalCall: (incidentId: string) => void;
  holdActiveCall: () => void;
  toggleMute: () => void;
  sendOperatorPrompt: (text: string) => void;
  askRehearsalFact: (incidentId: string, factId: FactId, question: string) => void;
  tagAssessment: (
    incidentId: string,
    category: IncidentCategory | null,
    severity: SeverityLevel | null,
  ) => void;
  dispatch: (incidentId: string, unitId: string) => void;
  resolveNow: (incidentId: string) => void;
  finishShift: () => void;
  resetShift: () => void;
  tick: (deltaSeconds: number) => void;
  clearBanner: () => void;
}

let liveClient: GeminiLiveCallClient | null = null;
let transcriptCounter = 0;

function appendTranscript(
  list: TranscriptEntry[],
  incidentId: string,
  speaker: TranscriptEntry['speaker'],
  text: string,
  timestamp: number,
): TranscriptEntry[] {
  const cleaned = text.trim();
  if (!cleaned) return list;

  // Coalesce streaming transcript fragments from the same speaker on the same incident
  const last = list[list.length - 1];
  if (
    last &&
    last.incidentId === incidentId &&
    last.speaker === speaker &&
    speaker !== 'system' &&
    timestamp - last.timestamp <= 4
  ) {
    const joined = last.text.endsWith(' ') || cleaned.startsWith(' ')
      ? `${last.text}${cleaned}`
      : `${last.text} ${cleaned}`;
    return [...list.slice(0, -1), { ...last, text: joined.trim(), timestamp }];
  }

  transcriptCounter += 1;
  return [
    ...list,
    {
      id: `tr-${transcriptCounter}`,
      incidentId,
      speaker,
      text: cleaned,
      timestamp,
    },
  ];
}

// Lightweight keyword fallback if the caller verbally mentions a fact before calling the tool
function inferFactsFromCallerText(incidentId: string, text: string): FactId[] {
  const lower = text.toLowerCase();
  const hits: FactId[] = [];
  if (incidentId === 'inc-fire-toa-payoh') {
    if (lower.includes('128') || (lower.includes('toa payoh') && lower.includes('lobby'))) {
      hits.push('location');
    }
    if (lower.includes('kitchen') && lower.includes('smoke')) hits.push('incident_type');
    if (lower.includes('neighbour') || lower.includes('neighbor') || lower.includes('trapped') || lower.includes('breathe')) {
      hits.push('casualties');
    }
    if (lower.includes('gas') || lower.includes('cylinder')) hits.push('hazards');
  } else if (incidentId === 'inc-medical-tampines') {
    if (lower.includes('tampines') && lower.includes('exit b')) hits.push('location');
    if (lower.includes('collapse') || lower.includes('cardiac')) hits.push('incident_type');
    if (lower.includes('unresponsive') || lower.includes('not breathing') || lower.includes('gasping')) {
      hits.push('casualties');
    }
    if (lower.includes('cpr') || lower.includes('aed') || lower.includes('compressions')) {
      hits.push('hazards');
    }
  } else if (incidentId === 'inc-accident-aye') {
    if (lower.includes('aye') && lower.includes('clementi')) hits.push('location');
    if (lower.includes('two-car') || lower.includes('lane 1') || lower.includes('collision')) {
      hits.push('incident_type');
    }
    if (lower.includes('pinned') || lower.includes('leg')) hits.push('casualties');
    if (lower.includes('petrol') || lower.includes('fuel') || lower.includes('leaking')) {
      hits.push('hazards');
    }
  }
  return hits;
}

export const useDispatchStore = create<DispatchStore>((set, get) => {
  const getClient = () => {
    if (!liveClient) {
      liveClient = new GeminiLiveCallClient({
        onStatus: (status, detail) => {
          set((s) => ({
            liveStatus: status,
            liveDetail: detail ?? s.liveDetail,
            banner:
              status === 'error' && detail
                ? { kind: 'error', text: detail }
                : status === 'connected'
                  ? { kind: 'success', text: `Live audio connected (${detail ?? s.geminiModel}). Speak into your mic.` }
                  : s.banner,
          }));
        },
        onTranscript: (speaker, text) => {
          set((s) => {
            const incidentId = s.game.selectedIncidentId;
            let nextGame = {
              ...s.game,
              transcript: appendTranscript(
                s.game.transcript,
                incidentId,
                speaker,
                text,
                s.game.elapsedSeconds,
              ),
            };

            if (speaker === 'caller') {
              const inferred = inferFactsFromCallerText(incidentId, text);
              for (const fid of inferred) {
                if (!nextGame.incidents[incidentId]?.discoveredFacts[fid]) {
                  nextGame = engineRecordFact(
                    nextGame,
                    incidentId,
                    fid,
                    undefined,
                    'transcript_fallback',
                  ).state;
                }
              }
            }

            return { game: nextGame };
          });
        },
        onFact: (incidentId, factId, summary) => {
          set((s) => {
            const res = engineRecordFact(s.game, incidentId, factId, summary, 'gemini_tool');
            if (!res.ok) return s;
            return {
              game: {
                ...res.state,
                transcript: appendTranscript(
                  res.state.transcript,
                  incidentId,
                  'system',
                  `Intel logged [${factId.replace('_', ' ')}]: ${summary || SCENARIO_MAP[incidentId]?.facts.find((f) => f.id === factId)?.groundTruth}`,
                  res.state.elapsedSeconds,
                ),
              },
            };
          });
        },
        onMicLevel: (level) => set({ micLevel: level }),
        onCallerSpeaking: (speaking) => set({ callerSpeaking: speaking }),
      });
    }
    return liveClient;
  };

  return {
    game: createInitialState(),
    liveStatus: 'idle',
    liveDetail: '',
    geminiConfigured: false,
    geminiModel: 'gemini-3.8-live',
    muted: false,
    micLevel: 0,
    callerSpeaking: false,
    banner: null,

    checkHealth: async () => {
      try {
        const res = await fetch('/api/health');
        if (!res.ok) return;
        const data = (await res.json()) as { geminiConfigured: boolean; model: string };
        set({
          geminiConfigured: Boolean(data.geminiConfigured),
          geminiModel: data.model || 'gemini-3.8-live',
        });
      } catch {
        // Ignore if server not yet up
      }
    },

    selectIncident: (incidentId) => {
      const { game, liveStatus } = get();
      if (game.selectedIncidentId !== incidentId && liveStatus !== 'idle') {
        getClient().stop();
      }
      const res = engineSelectIncident(game, incidentId);
      if (res.ok) set({ game: res.state });
    },

    answerLiveCall: async (incidentId) => {
      const { game } = get();
      const prevStatus = game.incidents[incidentId]?.status;
      const res = engineAnswerCall(game, incidentId);
      if (!res.ok) {
        set({ banner: { kind: 'error', text: res.error ?? 'Cannot answer call.' } });
        return;
      }

      const knownFacts = Object.keys(res.state.incidents[incidentId].discoveredFacts) as FactId[];
      set({
        game: {
          ...res.state,
          transcript: appendTranscript(
            res.state.transcript,
            incidentId,
            'system',
            prevStatus === 'on_hold' ? 'Call resumed on Gemini Live.' : 'Line answered — connecting Gemini Live voice...',
            res.state.elapsedSeconds,
          ),
        },
        muted: false,
        banner: null,
      });

      await getClient().start(incidentId, knownFacts, prevStatus === 'on_hold');
    },

    answerRehearsalCall: (incidentId) => {
      getClient().stop();
      const { game } = get();
      const scenario = SCENARIO_MAP[incidentId];
      const res = engineAnswerCall(game, incidentId);
      if (!res.ok || !scenario) return;

      const hasOpening = res.state.transcript.some(
        (t) => t.incidentId === incidentId && t.speaker === 'caller',
      );
      const nextTranscript = hasOpening
        ? res.state.transcript
        : appendTranscript(
            res.state.transcript,
            incidentId,
            'caller',
            scenario.openingLine,
            res.state.elapsedSeconds,
          );

      set({
        game: { ...res.state, transcript: nextTranscript },
        banner: {
          kind: 'info',
          text: 'Text Simulation Mode active. Click any quick question below to interrogate the caller.',
        },
      });
    },

    holdActiveCall: () => {
      const { game } = get();
      getClient().stop();
      const res = engineHoldCall(game, game.selectedIncidentId);
      if (res.ok) {
        set({
          game: {
            ...res.state,
            transcript: appendTranscript(
              res.state.transcript,
              game.selectedIncidentId,
              'system',
              'Caller placed on hold.',
              res.state.elapsedSeconds,
            ),
          },
        });
      }
    },

    toggleMute: () => {
      const next = !get().muted;
      getClient().setMuted(next);
      set({ muted: next });
    },

    sendOperatorPrompt: (text) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      const { game, liveStatus } = get();
      const incidentId = game.selectedIncidentId;

      if (liveStatus === 'connected') {
        getClient().sendText(trimmed);
        set({
          game: {
            ...game,
            transcript: appendTranscript(
              game.transcript,
              incidentId,
              'operator',
              trimmed,
              game.elapsedSeconds,
            ),
          },
        });
      }
    },

    askRehearsalFact: (incidentId, factId, question) => {
      const { game, liveStatus } = get();
      if (liveStatus === 'connected') {
        get().sendOperatorPrompt(question);
        return;
      }

      const scenario = SCENARIO_MAP[incidentId];
      const fact = scenario?.facts.find((f) => f.id === factId);
      if (!scenario || !fact) return;

      let nextGame = game;
      if (nextGame.incidents[incidentId].status !== 'active') {
        nextGame = engineAnswerCall(nextGame, incidentId).state;
      }
      nextGame = {
        ...nextGame,
        transcript: appendTranscript(
          nextGame.transcript,
          incidentId,
          'operator',
          question,
          nextGame.elapsedSeconds,
        ),
      };
      nextGame = engineRecordFact(nextGame, incidentId, factId, fact.groundTruth, 'operator_manual')
        .state;
      nextGame = {
        ...nextGame,
        transcript: appendTranscript(
          nextGame.transcript,
          incidentId,
          'caller',
          fact.groundTruth,
          nextGame.elapsedSeconds,
        ),
      };
      set({ game: nextGame });
    },

    tagAssessment: (incidentId, category, severity) => {
      const res = engineSetAssessment(get().game, incidentId, category, severity);
      if (res.ok) set({ game: res.state });
    },

    dispatch: (incidentId, unitId) => {
      const res = engineDispatchUnit(get().game, incidentId, unitId);
      if (!res.ok) {
        set({ banner: { kind: 'error', text: res.error ?? 'Dispatch rejected.' } });
        return;
      }
      const unit = res.state.units[unitId];
      set({
        game: {
          ...res.state,
          transcript: appendTranscript(
            res.state.transcript,
            incidentId,
            'system',
            `Dispatched ${unit.id} (${unit.callsign}) — ETA ${unit.etaSeconds}s.`,
            res.state.elapsedSeconds,
          ),
        },
        banner: {
          kind: 'success',
          text: `${unit.id} (${unit.callsign}) en route to ${SCENARIO_MAP[incidentId].district} — ETA ${unit.etaSeconds}s.`,
        },
      });
    },

    resolveNow: (incidentId) => {
      const { game } = get();
      if (game.selectedIncidentId === incidentId) {
        getClient().stop();
      }
      const res = engineResolveIncident(game, incidentId);
      if (res.ok) {
        set({
          game: res.state,
          banner: {
            kind: 'info',
            text: `Incident closed — Grade ${res.state.incidents[incidentId].evaluation?.grade} (${res.state.incidents[incidentId].evaluation?.score}/100).`,
          },
        });
      }
    },

    finishShift: () => {
      getClient().stop();
      set({ game: engineEndShift(get().game) });
    },

    resetShift: () => {
      getClient().stop();
      transcriptCounter = 0;
      set({
        game: createInitialState(),
        liveStatus: 'idle',
        muted: false,
        micLevel: 0,
        callerSpeaking: false,
        banner: null,
      });
    },

    tick: (deltaSeconds) => {
      set((s) => ({ game: tickSimulation(s.game, deltaSeconds) }));
    },

    clearBanner: () => set({ banner: null }),
  };
});
