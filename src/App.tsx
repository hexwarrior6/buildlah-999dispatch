import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Crosshair,
  MapPin,
  Mic,
  MicOff,
  Pause,
  Phone,
  PhoneCall,
  Radio,
  RotateCcw,
  Send,
  Sparkles,
  Truck,
  Volume2,
  X,
} from 'lucide-react';
import { SCENARIO_MAP, SCENARIOS } from '../shared/scenarios';
import type { EmergencyService, FleetUnit, IncidentCategory, SeverityLevel } from '../shared/types';
import { ShiftDebriefModal } from './components/ShiftDebriefModal';
import { TacticalMap } from './components/TacticalMap';
import { useDispatchStore } from './store/useDispatchStore';

function formatClock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function unitPortraitPath(unit: FleetUnit): string {
  if (unit.service === 'police') return '/art/police-portrait.webp';
  if (unit.service === 'medical') return '/art/ambulance-portrait.webp';
  return unit.id === 'F-01' ? '/art/red_rhino-portrait.webp' : '/art/fire-portrait.webp';
}

const SERVICE_ACCENT: Record<EmergencyService, string> = {
  police: 'border-sky-500/40 text-sky-300',
  fire: 'border-orange-500/40 text-orange-300',
  medical: 'border-emerald-500/40 text-emerald-300',
};

export function App() {
  const {
    game,
    liveStatus,
    geminiConfigured,
    geminiModel,
    muted,
    micLevel,
    callerSpeaking,
    banner,
    checkHealth,
    selectIncident,
    answerLiveCall,
    answerRehearsalCall,
    holdActiveCall,
    toggleMute,
    sendOperatorPrompt,
    askRehearsalFact,
    tagAssessment,
    dispatch,
    resolveNow,
    finishShift,
    resetShift,
    tick,
    clearBanner,
  } = useDispatchStore();

  const [operatorInput, setOperatorInput] = useState('');
  const [focusNonce, setFocusNonce] = useState(0);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    void checkHealth();
  }, [checkHealth]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      tick(0.5);
    }, 500);
    return () => window.clearInterval(timer);
  }, [tick]);

  const scenario = SCENARIO_MAP[game.selectedIncidentId] ?? SCENARIOS[0];
  const incident = game.incidents[scenario.id];
  const incidentTranscript = game.transcript.filter((t) => t.incidentId === scenario.id);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [incidentTranscript.length]);

  const resolvedCount = Object.values(game.incidents).filter((i) => i.status === 'resolved').length;
  const isLiveConnected = liveStatus === 'connected';
  const isLiveConnecting = liveStatus === 'connecting';

  const handleSendText = (e: React.FormEvent) => {
    e.preventDefault();
    if (!operatorInput.trim()) return;
    if (isLiveConnected) {
      sendOperatorPrompt(operatorInput);
    } else {
      const nextUndiscovered = scenario.facts.find((f) => !incident.discoveredFacts[f.id]);
      if (nextUndiscovered) {
        askRehearsalFact(scenario.id, nextUndiscovered.id, operatorInput);
      }
    }
    setOperatorInput('');
  };

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-slate-950 text-slate-100">
      {/* FULL-SCREEN SINGAPORE TACTICAL MAP */}
      <TacticalMap
        incidents={game.incidents}
        units={game.units}
        selectedIncidentId={scenario.id}
        focusNonce={focusNonce}
        onSelectIncident={selectIncident}
      />

      {/* TOP FLOATING HUD BAR */}
      <header className="pointer-events-none fixed inset-x-0 top-0 z-20 p-3">
        <div className="pointer-events-auto mx-auto flex max-w-[1640px] flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-700/70 bg-slate-950/85 px-4 py-2.5 shadow-2xl backdrop-blur-md">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-red-500/20 text-red-400 ring-1 ring-red-500/50">
              <Radio className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-tactical text-sm font-bold tracking-wide text-white sm:text-base">
                999 / 995 LIVE DISPATCH
              </h1>
              <p className="text-[11px] text-slate-400">
                What&apos;s Your Emergency? · Gemini Live Voice + Deterministic Engine
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium ${
                geminiConfigured
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              {geminiConfigured ? `Gemini Live (${geminiModel})` : 'No GEMINI_API_KEY (Text Sim)'}
            </span>

            <span className="font-tactical rounded-lg border border-slate-700/80 bg-slate-900/90 px-2.5 py-1 text-cyan-300">
              {formatClock(game.elapsedSeconds)}
            </span>

            <span className="rounded-lg border border-slate-700/80 bg-slate-900/90 px-2.5 py-1 text-slate-300">
              Resolved <strong className="text-cyan-400">{resolvedCount}</strong>/{SCENARIOS.length}
            </span>

            <button
              onClick={() => setFocusNonce((n) => n + 1)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900/90 px-2.5 py-1.5 text-slate-200 transition hover:border-cyan-500/60 hover:text-cyan-300"
              title="Center map on selected incident"
            >
              <Crosshair className="h-3.5 w-3.5" />
              Center
            </button>

            <button
              onClick={finishShift}
              className="rounded-lg border border-slate-700 bg-slate-800/90 px-3 py-1.5 font-semibold text-slate-100 transition hover:bg-slate-700"
            >
              End Shift
            </button>

            <button
              onClick={resetShift}
              className="inline-flex items-center rounded-lg border border-slate-800 bg-slate-900/90 p-1.5 text-slate-400 transition hover:text-white"
              title="Reset shift"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Floating Toast Banner */}
        {banner && (
          <div className="pointer-events-auto mx-auto mt-2 max-w-2xl">
            <div
              className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-xs shadow-xl backdrop-blur-md ${
                banner.kind === 'error'
                  ? 'border-red-500/50 bg-red-950/90 text-red-100'
                  : banner.kind === 'success'
                    ? 'border-emerald-500/50 bg-emerald-950/90 text-emerald-100'
                    : 'border-cyan-500/50 bg-slate-950/90 text-cyan-100'
              }`}
            >
              <span>{banner.text}</span>
              <button onClick={clearBanner} className="opacity-70 hover:opacity-100">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </header>

      {/* LEFT FLOATING PANEL: CALL QUEUE + LIVE GEMINI VOICE COMMS */}
      <aside className="pointer-events-none fixed bottom-3 left-3 top-20 z-10 flex w-[380px] max-w-[calc(100vw-24px)] flex-col gap-3">
        {/* Call Queue Strip */}
        <div className="pointer-events-auto rounded-2xl border border-slate-700/70 bg-slate-950/85 p-3 shadow-2xl backdrop-blur-md">
          <div className="mb-2 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <span>Incoming Emergency Lines</span>
            <span className="text-cyan-400">{SCENARIOS.length} Active</span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {SCENARIOS.map((sc) => {
              const st = game.incidents[sc.id];
              const selected = sc.id === scenario.id;
              return (
                <button
                  key={sc.id}
                  onClick={() => selectIncident(sc.id)}
                  className={`rounded-xl border p-2 text-left transition ${
                    selected
                      ? 'border-cyan-400/80 bg-cyan-950/50 ring-1 ring-cyan-400/40'
                      : 'border-slate-800 bg-slate-900/75 hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`rounded px-1 py-0.5 text-[10px] font-black ${
                        sc.hotline === '995'
                          ? 'bg-red-500/25 text-red-300'
                          : 'bg-sky-500/25 text-sky-300'
                      }`}
                    >
                      {sc.hotline}
                    </span>
                    {st.status === 'ringing' && (
                      <span className="h-2 w-2 animate-ping rounded-full bg-red-400" />
                    )}
                    {st.status === 'active' && (
                      <span className="h-2 w-2 rounded-full bg-emerald-400" />
                    )}
                    {st.status === 'resolved' && (
                      <span className="text-[10px] font-black text-cyan-300">
                        {st.evaluation?.grade}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 truncate text-[11px] font-bold text-white">
                    {sc.district}
                  </div>
                  <div className="truncate text-[10px] text-slate-400">{sc.callerName}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Live Voice Call Console */}
        <div className="pointer-events-auto flex min-h-0 flex-1 flex-col rounded-2xl border border-slate-700/70 bg-slate-950/85 shadow-2xl backdrop-blur-md">
          <div className="border-b border-slate-800/90 p-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-tactical text-xs font-bold text-red-400">
                    {scenario.hotline}
                  </span>
                  <h2 className="truncate text-sm font-bold text-white">{scenario.callerName}</h2>
                  <span className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] text-slate-300">
                    {scenario.voiceName}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-[11px] text-slate-400">{scenario.title}</p>
              </div>

              {incident.status !== 'resolved' && (
                <div className="flex shrink-0 items-center gap-1.5">
                  {!isLiveConnected && !isLiveConnecting ? (
                    <>
                      <button
                        onClick={() => void answerLiveCall(scenario.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-2.5 py-1.5 text-xs font-bold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400"
                      >
                        <PhoneCall className="h-3.5 w-3.5" />
                        Live Voice
                      </button>
                      <button
                        onClick={() => answerRehearsalCall(scenario.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-700"
                        title="Text Simulation Mode (no mic needed)"
                      >
                        <Phone className="h-3.5 w-3.5" />
                        Sim
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        onClick={toggleMute}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                          muted
                            ? 'bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/50'
                            : 'bg-slate-800 text-white hover:bg-slate-700'
                        }`}
                      >
                        {muted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                      </button>
                      <button
                        onClick={holdActiveCall}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/15 px-2.5 py-1.5 text-xs font-semibold text-red-200 hover:bg-red-500/25"
                      >
                        <Pause className="h-3.5 w-3.5" />
                        Hold
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            {(isLiveConnected || isLiveConnecting) && (
              <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-emerald-500/35 bg-emerald-950/40 px-2.5 py-1.5 text-[11px]">
                <div className="flex items-center gap-2 truncate text-emerald-200">
                  <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-emerald-400" />
                  <span className="truncate">
                    {isLiveConnecting
                      ? 'Connecting Gemini Live...'
                      : callerSpeaking
                        ? `${scenario.callerName} speaking (barge-in ready)`
                        : 'Mic live — speak now'}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {callerSpeaking && <Volume2 className="h-3.5 w-3.5 text-cyan-400" />}
                  <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full bg-emerald-400 transition-all duration-75"
                      style={{ width: `${Math.round(micLevel * 100)}%` }}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Transcript Stream */}
          <div className="flex-1 space-y-2 overflow-y-auto p-3">
            {incidentTranscript.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 p-4 text-center text-xs text-slate-400">
                <PhoneCall className="mb-2 h-6 w-6 text-slate-600" />
                <p className="font-semibold text-slate-200">Line {scenario.hotline} ringing</p>
                <p className="mt-1 text-[11px] text-slate-500">
                  Click <strong className="text-emerald-400">Live Voice</strong> for real-time
                  Gemini audio, or <strong className="text-slate-300">Sim</strong> to test by text.
                </p>
              </div>
            ) : (
              incidentTranscript.map((entry) => (
                <div
                  key={entry.id}
                  className={`flex flex-col ${
                    entry.speaker === 'operator'
                      ? 'items-end'
                      : entry.speaker === 'system'
                        ? 'items-center'
                        : 'items-start'
                  }`}
                >
                  {entry.speaker === 'system' ? (
                    <div className="rounded-full border border-cyan-500/35 bg-cyan-950/60 px-2.5 py-0.5 text-[10px] font-medium text-cyan-300">
                      {entry.text}
                    </div>
                  ) : (
                    <div
                      className={`max-w-[88%] rounded-xl px-3 py-1.5 text-xs leading-relaxed ${
                        entry.speaker === 'operator'
                          ? 'rounded-br-sm bg-cyan-600 text-white'
                          : 'rounded-bl-sm border border-slate-800 bg-slate-900/95 text-slate-100'
                      }`}
                    >
                      <div className="mb-0.5 text-[9px] font-bold uppercase tracking-wider opacity-70">
                        {entry.speaker === 'operator' ? 'Operator' : scenario.callerName}
                      </div>
                      {entry.text}
                    </div>
                  )}
                </div>
              ))
            )}
            <div ref={transcriptEndRef} />
          </div>

          {/* Quick Questions & Text Input */}
          {incident.status !== 'resolved' && (
            <div className="border-t border-slate-800/90 p-2.5">
              <div className="mb-2 flex flex-wrap gap-1">
                {scenario.facts.map((fact, idx) => {
                  const found = Boolean(incident.discoveredFacts[fact.id]);
                  const q = scenario.sampleQuestions[idx] ?? `Ask ${fact.label}`;
                  return (
                    <button
                      key={fact.id}
                      onClick={() => askRehearsalFact(scenario.id, fact.id, q)}
                      className={`rounded-md border px-2 py-1 text-[10px] leading-tight transition ${
                        found
                          ? 'border-emerald-500/30 bg-emerald-950/30 text-emerald-300/80'
                          : 'border-slate-700 bg-slate-900/90 text-slate-200 hover:border-cyan-400/60'
                      }`}
                    >
                      {found ? '✓ ' : '? '}
                      {fact.label}
                    </button>
                  );
                })}
              </div>

              <form onSubmit={handleSendText} className="flex gap-1.5">
                <input
                  type="text"
                  value={operatorInput}
                  onChange={(e) => setOperatorInput(e.target.value)}
                  placeholder={isLiveConnected ? 'Speak or type...' : 'Ask a question...'}
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-900/90 px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                />
                <button
                  type="submit"
                  className="inline-flex items-center justify-center rounded-lg bg-cyan-500 px-2.5 py-1.5 text-slate-950 transition hover:bg-cyan-400"
                >
                  <Send className="h-3.5 w-3.5" />
                </button>
              </form>
            </div>
          )}
        </div>
      </aside>

      {/* RIGHT FLOATING PANEL: INTEL BOARD & DETERMINISTIC FLEET DISPATCH */}
      <aside className="pointer-events-none fixed bottom-3 right-3 top-20 z-10 hidden w-[360px] flex-col gap-3 lg:flex">
        {/* Verified Intel & Triage */}
        <div className="pointer-events-auto rounded-2xl border border-slate-700/70 bg-slate-950/85 p-3.5 shadow-2xl backdrop-blur-md">
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Verified Intel
            </h2>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                incident.locationConfirmed
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-amber-500/20 text-amber-300'
              }`}
            >
              <MapPin className="h-3 w-3" />
              {incident.locationConfirmed ? 'Location Locked' : 'Confirm Location'}
            </span>
          </div>

          <div className="space-y-1.5">
            {scenario.facts.map((fact) => {
              const discovered = incident.discoveredFacts[fact.id];
              return (
                <div
                  key={fact.id}
                  className={`rounded-lg border px-2.5 py-1.5 text-[11px] ${
                    discovered
                      ? 'border-emerald-500/35 bg-emerald-950/30'
                      : 'border-slate-800 bg-slate-900/70'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 font-semibold text-slate-200">
                    <span className="flex items-center gap-1.5">
                      {discovered ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <AlertTriangle className="h-3.5 w-3.5 text-slate-500" />
                      )}
                      {fact.label}
                    </span>
                    {discovered && (
                      <span className="text-[9px] uppercase text-emerald-400/80">
                        {discovered.source === 'gemini_tool' ? 'Gemini Tool' : 'Verified'}
                      </span>
                    )}
                  </div>
                  {discovered && <p className="mt-0.5 text-[10px] text-slate-300">{discovered.detail}</p>}
                </div>
              );
            })}
          </div>

          {incident.status !== 'resolved' && (
            <div className="mt-2.5 grid grid-cols-2 gap-2 border-t border-slate-800 pt-2.5">
              <div>
                <div className="mb-1 text-[9px] font-bold uppercase text-slate-400">Type</div>
                <div className="flex flex-wrap gap-1">
                  {(['fire', 'medical', 'accident'] as IncidentCategory[]).map((cat) => (
                    <button
                      key={cat}
                      onClick={() => tagAssessment(scenario.id, cat, null)}
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold capitalize ${
                        incident.operatorCategory === cat
                          ? 'bg-cyan-500 text-slate-950'
                          : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="mb-1 text-[9px] font-bold uppercase text-slate-400">Severity</div>
                <div className="flex flex-wrap gap-1">
                  {(['medium', 'high', 'critical'] as SeverityLevel[]).map((sev) => (
                    <button
                      key={sev}
                      onClick={() => tagAssessment(scenario.id, null, sev)}
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold capitalize ${
                        incident.operatorSeverity === sev
                          ? 'bg-red-500 text-white'
                          : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      {sev}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Fleet Dispatch with Vehicle Portraits */}
        <div className="pointer-events-auto flex min-h-0 flex-1 flex-col rounded-2xl border border-slate-700/70 bg-slate-950/85 p-3.5 shadow-2xl backdrop-blur-md">
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <Truck className="h-3.5 w-3.5 text-cyan-400" />
              Fleet Dispatch
            </h2>
            {incident.status !== 'resolved' && incident.dispatchedUnitIds.length > 0 && (
              <button
                onClick={() => resolveNow(scenario.id)}
                className="rounded-md bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-cyan-300 hover:bg-slate-700"
              >
                Close & Rate
              </button>
            )}
          </div>

          {incident.status === 'resolved' && incident.evaluation ? (
            <div className="rounded-xl border border-cyan-500/40 bg-cyan-950/35 p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase text-cyan-300">Resolved</span>
                <span className="font-tactical text-base font-black text-white">
                  {incident.evaluation.grade}{' '}
                  <span className="text-xs font-semibold text-cyan-300">
                    ({incident.evaluation.score}/100)
                  </span>
                </span>
              </div>
              <ul className="mt-2 space-y-1 text-[11px] text-slate-300">
                {incident.evaluation.feedback.map((f, i) => (
                  <li key={i}>• {f}</li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="grid flex-1 grid-cols-2 gap-2 overflow-y-auto pr-0.5">
              {Object.values(game.units).map((unit) => {
                const isAssignedHere = unit.assignedIncidentId === scenario.id;
                const canDispatch =
                  unit.status === 'available' &&
                  incident.locationConfirmed &&
                  incident.status !== 'resolved';

                return (
                  <div
                    key={unit.id}
                    className={`flex flex-col justify-between rounded-xl border p-2 text-[11px] ${
                      isAssignedHere
                        ? 'border-cyan-400/60 bg-cyan-950/35'
                        : 'border-slate-800 bg-slate-900/75'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`font-tactical rounded border px-1.5 py-0.5 text-[10px] font-bold ${SERVICE_ACCENT[unit.service]}`}
                      >
                        {unit.id}
                      </span>
                      <span className="text-[9px] font-bold uppercase text-slate-400">
                        {unit.status === 'available'
                          ? 'Ready'
                          : unit.status === 'en_route'
                            ? `${Math.ceil(unit.etaSeconds)}s`
                            : 'Scene'}
                      </span>
                    </div>

                    <div className="my-1.5 flex items-center gap-2">
                      <img
                        src={unitPortraitPath(unit)}
                        alt={unit.callsign}
                        className="h-9 w-9 shrink-0 rounded-lg bg-slate-950/70 object-contain p-0.5"
                      />
                      <div className="min-w-0">
                        <div className="truncate text-[11px] font-bold text-white">
                          {unit.callsign}
                        </div>
                        <div className="truncate text-[10px] text-slate-400">{unit.station}</div>
                      </div>
                    </div>

                    <button
                      disabled={!canDispatch}
                      onClick={() => dispatch(scenario.id, unit.id)}
                      className={`w-full rounded-lg py-1 text-[10px] font-bold transition ${
                        canDispatch
                          ? 'bg-cyan-500 text-slate-950 hover:bg-cyan-400'
                          : isAssignedHere
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'cursor-not-allowed bg-slate-800 text-slate-500'
                      }`}
                    >
                      {isAssignedHere
                        ? unit.status === 'on_scene'
                          ? 'On Scene'
                          : 'En Route'
                        : !incident.locationConfirmed
                          ? 'Verify Location'
                          : unit.status === 'available'
                            ? 'Dispatch'
                            : 'Busy'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {incident.status !== 'resolved' && incident.onSceneProgress > 0 && (
            <div className="mt-2.5">
              <div className="mb-1 flex justify-between text-[10px] text-emerald-300">
                <span>Resolving on scene...</span>
                <span>{Math.round(incident.onSceneProgress * 100)}%</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-emerald-400 transition-all duration-300"
                  style={{ width: `${Math.round(incident.onSceneProgress * 100)}%` }}
                />
              </div>
            </div>
          )}
        </div>
      </aside>

      <ShiftDebriefModal game={game} onReset={resetShift} />
    </div>
  );
}

export default App;
