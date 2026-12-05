import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { openMicrophone } from '../audio/microphone';
import { loadShift, saveShift } from '../platform/saves';
import { createShift } from '../session/shift';
import type { Command } from '../session/commands';
import { scriptedDialogue, type Utterance } from '../npc/conversation';
import type { Channel } from '../communication/channel';
import type { IncidentKind, IncidentView, Position } from '../simulation';
import { VoiceChannel } from '../demo/VoiceChannel';

const SectorMap = lazy(() => import('../map/SectorMap'));

const unitNames: Record<string, string> = {
  police: 'Patrol Car',
  traffic_police: 'Traffic Moto',
  fire: 'Fire Engine',
  ambulance: 'Ambulance',
  red_rhino: 'Red Rhino',
  rescue: 'Heavy Rescue',
};

const kindLabels: Record<IncidentKind, string> = {
  fire: 'STRUCTURE FIRE',
  medical: 'MEDICAL EMERGENCY',
  traffic_accident: 'ROAD COLLISION',
  crime: 'CRIME IN PROGRESS',
  rescue: 'TECHNICAL RESCUE',
  public_safety: 'PUBLIC DISTURBANCE',
};

const kindAdvice: Record<IncidentKind, string> = {
  fire: 'SCDF FIRE & MEDICAL INTERVENTION LIKELY',
  medical: 'SCDF AMBULANCE INTERVENTION NEEDED',
  traffic_accident: 'TRAFFIC POLICE & AMBULANCE NEEDED',
  crime: 'SPF PATROL INTERVENTION NEEDED',
  rescue: 'SCDF RESCUE & RED RHINO NEEDED',
  public_safety: 'SPF PATROL RESPONSE NEEDED',
};

const department = (type: string) =>
  type.includes('police')
    ? 'police'
    : type === 'ambulance'
      ? 'ambulance'
      : 'fire';

function formatCountdown(ms: number) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${String(sec).padStart(2, '0')}`;
}

function gradeFor(score: number) {
  if (score >= 90) return 'S';
  if (score >= 78) return 'A';
  if (score >= 60) return 'B';
  return 'C';
}

function Icon({ name }: { name: string }) {
  return (
    <svg className="icon" aria-hidden="true">
      <use href={'/art/dispatch-icons.svg#' + name} />
    </svg>
  );
}

type CardTab = 'info' | 'dialogue' | 'onsite';

export function DispatchDesk() {
  const handset = useRef<{ pickup(): void; stop(): void }>(null);
  const [screen, setScreen] = useState<'title' | 'game'>('title');
  const [voiceBanner, setVoiceBanner] = useState<{
    live: boolean;
    model?: string;
  }>({ live: false });
  const [shiftKey, resetVoice] = useState(0);
  const [shift, setShift] = useState(createShift);
  const [world, setWorld] = useState(shift.snapshot);
  const [selection, select] = useState('');
  const [selectedUnit, selectUnit] = useState('');
  const [cardOpen, setCardOpen] = useState(false);
  const [cardTab, setCardTab] = useState<CardTab>('dialogue');
  const [unitsDrawerOpen, setUnitsDrawerOpen] = useState(true);
  const [incidentsDrawerOpen, setIncidentsDrawerOpen] = useState(true);
  const [unitFilter, setUnitFilter] = useState('all');
  const [rate, setRate] = useState(1); // Start running at 1x by default!
  const [message, notify] = useState('Shift active. Stand by for 995 / 999 calls.');
  const [busy, setBusy] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [focusTarget, setFocusTarget] = useState<{
    position: Position;
    key: number;
  } | null>(null);
  const [unitBubbles, setUnitBubbles] = useState<Record<string, string>>({});
  const bubbleTimers = useRef<Record<string, number>>({});
  const knownLocationsRef = useRef(new Set<string>());

  useEffect(() => {
    const sync = () => setFullscreen(Boolean(document.fullscreenElement));
    sync();
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/voice/demo/status', { signal: controller.signal })
      .then((r) => r.json())
      .then((v) => {
        if (!controller.signal.aborted) {
          setVoiceBanner({ live: v.live === true, model: v.model });
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      notify('Full screen is unavailable in this browser window.');
    }
  }

  function showUnitBubble(unitId: string, text: string) {
    setUnitBubbles((prev) => ({ ...prev, [unitId]: text }));
    if (bubbleTimers.current[unitId]) {
      window.clearTimeout(bubbleTimers.current[unitId]);
    }
    bubbleTimers.current[unitId] = window.setTimeout(() => {
      setUnitBubbles((prev) => {
        const next = { ...prev };
        delete next[unitId];
        return next;
      });
    }, 4500);
  }

  function flyTo(position: Position) {
    setFocusTarget({ position, key: Date.now() + Math.random() });
  }

  const current: IncidentView | undefined =
    world.incidents.find((item) => item.id === selection) ?? world.incidents[0];
  const running = world.phase === 'running';
  const activeIncident =
    current && !['failed', 'resolved'].includes(current.status);
  const anyCallActive = world.incidents.some((inc) => inc.call === 'active');

  // Tactical 0.2x slow-motion automatically during active emergency calls!
  const effectiveRate =
    screen !== 'game' || rate === 0
      ? 0
      : anyCallActive && rate === 1
        ? 0.2
        : rate;

  useEffect(() => {
    if (!running || effectiveRate === 0 || busy) return;
    const tickMs = 125;
    const simStepMs = Math.max(25, Math.round(tickMs * effectiveRate));
    const timer = window.setInterval(() => {
      shift.submit({ type: 'advance', milliseconds: simStepMs });
      setWorld(shift.snapshot());
    }, tickMs);
    return () => window.clearInterval(timer);
  }, [shift, effectiveRate, running, busy]);

  // Auto-fly when an incident's location is newly confirmed
  useEffect(() => {
    for (const inc of world.incidents) {
      if (inc.knowledge.location && !knownLocationsRef.current.has(inc.id)) {
        knownLocationsRef.current.add(inc.id);
        flyTo(inc.knowledge.location.position);
        notify(`Location confirmed: ${inc.knowledge.location.label}`);
      }
    }
  }, [world.incidents]);

  const unit =
    world.units.find((row) => row.id === selectedUnit) ?? world.units[0];
  const knownLocation = current?.knowledge.location;
  const clock = new Date(Date.UTC(2026, 11, 5, 14, 0) + world.timeMs)
    .toISOString()
    .slice(11, 19);
  const score = shift.debrief();

  const queuedCalls = world.incidents.filter(
    (inc) => inc.call === 'queued' && inc.closedAtMs === undefined,
  );
  const needsDispatchCalls = world.incidents.filter((inc) => {
    if (inc.closedAtMs !== undefined || !inc.knowledge.location) return false;
    const assigned = world.units.some(
      (u) => u.status !== 'available' && u.incidentId === inc.id,
    );
    return !assigned;
  });

  function send(command: Command) {
    const result = shift.submit(command);
    if (!result.ok) notify(result.error.message);
    setWorld(shift.snapshot());
    return result.ok;
  }

  async function speak(address: Channel, utterance: Utterance) {
    setBusy(true);
    const result = await shift.speak(address, utterance, scriptedDialogue);
    setBusy(false);
    if (result.message) notify(result.message);
    setWorld(shift.snapshot());
  }

  function replace(next: ReturnType<typeof createShift>) {
    shift.closeChannel();
    knownLocationsRef.current.clear();
    setShift(next);
    resetVoice((key) => key + 1);
    setRate(1);
    setWorld(next.snapshot());
    select('');
    setCardOpen(false);
    notify('New shift started. Stand by for incoming calls.');
  }

  async function checkMic() {
    setBusy(true);
    try {
      const mic = await openMicrophone();
      try {
        notify('Microphone ready. Live voice input verified.');
      } finally {
        mic.close();
      }
    } catch {
      notify('Microphone unavailable. Check browser permissions.');
    } finally {
      setBusy(false);
    }
  }

  async function persist(mode: 'save' | 'load') {
    setBusy(true);
    try {
      if (mode === 'load') {
        replace(await loadShift());
        setScreen('game');
      } else {
        await saveShift(shift);
      }
      notify(mode === 'load' ? 'Shift restored.' : 'Shift saved.');
    } catch (e) {
      notify(
        e instanceof Error && e.message === 'No saved shift in this browser.'
          ? e.message
          : 'Unable to ' + mode + ' this shift.',
      );
    } finally {
      setBusy(false);
    }
  }

  function dispatchUnitTo(unitId: string, incident?: IncidentView) {
    const target = incident ?? current;
    if (!target || !target.knowledge.location) {
      notify('Confirm the caller location before dispatching units.');
      return;
    }
    const ok = send({ type: 'dispatch', incident: target.id, unit: unitId });
    if (ok) {
      const label = target.knowledge.location.label.split('·')[0].trim();
      showUnitBubble(unitId, `En route to ${label}!`);
      notify(`${unitId} dispatched to ${target.knowledge.location.label}.`);
      if (rate === 0) setRate(1);
    }
  }

  function openIncident(inc: IncidentView, tab?: CardTab) {
    select(inc.id);
    setCardOpen(true);
    setIncidentsDrawerOpen(false);
    if (tab) setCardTab(tab);
    else if (inc.call === 'queued' || inc.call === 'active') setCardTab('dialogue');
    else setCardTab('info');
    if (inc.knowledge.location) flyTo(inc.knowledge.location.position);
  }

  function answerCall(inc: IncidentView) {
    select(inc.id);
    setCardOpen(true);
    setIncidentsDrawerOpen(false);
    setCardTab('dialogue');
    if (inc.call === 'active') return;
    if (send({ type: 'call', incident: inc.id, action: 'answer' })) {
      notify(`Connected to ${inc.channel} caller (${inc.callerName}).`);
      window.setTimeout(() => handset.current?.pickup(), 0);
    }
  }

  const assignedUnits = current
    ? world.units.filter(
        (u) => u.status !== 'available' && u.incidentId === current.id,
      )
    : [];

  const availableUnits = world.units.filter((u) => u.status === 'available');

  const notes = current && (
    <div className="case-notes">
      {current.knowledge.opening && (
        <blockquote>“{current.knowledge.opening}”</blockquote>
      )}
      {current.availableQuestions.length > 0 && (
        <div className="quick-questions">
          {current.availableQuestions.map((q) => (
            <button
              className="question"
              key={q.factId}
              disabled={busy}
              onClick={() =>
                speak(
                  { role: 'caller', incident: current.id },
                  { text: q.prompt, training: { fact: q.factId } },
                )
              }
            >
              {q.prompt}
            </button>
          ))}
        </div>
      )}
      {current.knowledge.facts.map((f) => (
        <p key={f.id} className="fact-item">
          ✓ {f.text}
        </p>
      ))}
    </div>
  );

  if (screen === 'title') {
    return (
      <main className="op-title-screen">
        <div className="title-grid-bg" aria-hidden="true" />
        <section className="title-card">
          <div className="op-panel-head">
            <span>SINGAPORE EMERGENCY OPERATIONS COMMAND · 999 / 995</span>
            <span className={`gemini-pill ${voiceBanner.live ? 'online' : ''}`}>
              {voiceBanner.live
                ? `● ${voiceBanner.model || 'Gemini 3.8 Live'} Ready`
                : '● Training Mode'}
            </span>
          </div>

          <div className="title-hero">
            <div className="title-logo-row">
              <img src="/art/dispatch-mark.svg" alt="" />
              <div>
                <small>VOICE-CONTROLLED DISPATCH SIMULATOR</small>
                <h1>WHAT’S YOUR EMERGENCY?</h1>
              </div>
            </div>
            <p className="title-lead">
              Step into the Singapore 999 / 995 dispatch desk. Speak naturally
              with panicked AI callers powered by <b>Gemini Live</b>, extract
              critical locations and hazards under time pressure, and route
              SCDF &amp; SPF units across Singapore’s live road network.
            </p>
          </div>

          <div className="title-steps">
            <div className="title-step">
              <span>01</span>
              <h3>Answer Live Calls</h3>
              <p>
                Talk to real-time AI callers with distinct voices, emotions, and
                natural interruptions. Time slows to 0.2× while you’re on the line.
              </p>
            </div>
            <div className="title-step">
              <span>02</span>
              <h3>Verify Critical Intel</h3>
              <p>
                Ask for exact entrances, injuries, and hazards. Confirmed clues
                automatically pin the incident on the tactical map.
              </p>
            </div>
            <div className="title-step">
              <span>03</span>
              <h3>Dispatch &amp; Resolve</h3>
              <p>
                Deploy fire engines, ambulances, and patrol units by click or
                radio voice. Deterministic engine scores your speed &amp; accuracy.
              </p>
            </div>
          </div>

          <div className="title-fleet-strip">
            <img src="/art/fire-portrait.webp" alt="Fire engine" />
            <img src="/art/ambulance-portrait.webp" alt="Ambulance" />
            <img src="/art/police-portrait.webp" alt="Police car" />
            <img src="/art/traffic_police-portrait.webp" alt="Traffic motorcycle" />
            <img src="/art/red_rhino-portrait.webp" alt="Red Rhino" />
            <img src="/art/rescue-portrait.webp" alt="Heavy rescue" />
          </div>

          <div className="title-cta-row">
            <button
              type="button"
              className="primary-btn title-start-btn"
              onClick={() => {
                replace(createShift());
                setScreen('game');
              }}
            >
              ▶ START DISPATCH SHIFT
            </button>
            <button
              type="button"
              className="title-sec-btn"
              disabled={busy}
              onClick={() => persist('load')}
            >
              Resume Saved Shift
            </button>
            <button
              type="button"
              className="title-sec-btn"
              disabled={busy}
              onClick={checkMic}
            >
              <Icon name="mic" />
              Test Microphone
            </button>
          </div>

          {message && (
            <p className="title-status" role="status">
              {message}
            </p>
          )}

          <footer className="title-foot">
            <span>Built for JustBuildLah with Gemini 4</span>
            <span>Gemini 3.8 Live · MapLibre GL · Google Cloud Run</span>
          </footer>
        </section>
      </main>
    );
  }

  return (
    <main className="op-shell">
      {/* TOP TACTICAL BAR */}
      <header className="op-topbar">
        <div className="op-brand">
          <button
            type="button"
            className="menu-back-btn"
            title="Return to main menu"
            onClick={() => {
              handset.current?.stop();
              setScreen('title');
            }}
          >
            ←
          </button>
          <img src="/art/dispatch-mark.svg" alt="" />
          <div>
            <h1>WHAT’S YOUR EMERGENCY?</h1>
            <small>SINGAPORE 999 / 995 DISPATCH</small>
          </div>
        </div>

        <div className="op-ticker" role="status" aria-live="polite">
          <Icon name="radio" />
          <span>{message}</span>
        </div>

        <div className="op-clock-cluster">
          <div className="op-dial" title="Shift clock">
            <span>{clock}</span>
          </div>
          <div className="op-speed" aria-label="Playback speed">
            {([0, 1, 2, 4] as const).map((n) => (
              <button
                key={n}
                type="button"
                disabled={!running}
                aria-label={n === 0 ? 'Pause clock' : 'Play at ' + n + '×'}
                aria-pressed={rate === n}
                onClick={() => setRate(n)}
              >
                {n === 0 ? '❚❚' : n === 1 ? '▶' : `${n}×`}
              </button>
            ))}
            {rate === 0 && (
              <button
                type="button"
                className="step-btn"
                disabled={busy || !running}
                title="Advance 10 seconds"
                onClick={() => send({ type: 'advance', milliseconds: 10000 })}
              >
                +10s
              </button>
            )}
          </div>
          {anyCallActive && effectiveRate < 1 && effectiveRate > 0 && (
            <span className="slowmo-badge" title="Tactical slow-motion during active call">
              0.2× CALL
            </span>
          )}
        </div>

        <div className="op-actions">
          <button type="button" disabled={busy} onClick={checkMic} title="Check microphone">
            <Icon name="mic" />
            Mic
          </button>
          <button type="button" disabled={busy} onClick={() => persist('save')} title="Save shift">
            Save
          </button>
          <button type="button" disabled={busy} onClick={() => persist('load')} title="Load shift">
            Load
          </button>
          {running ? (
            <button
              type="button"
              className="danger-btn"
              disabled={busy}
              onClick={() => send({ type: 'finish' })}
            >
              End Shift
            </button>
          ) : (
            <button
              type="button"
              className="primary-btn"
              disabled={busy}
              onClick={() => replace(createShift())}
            >
              New Shift
            </button>
          )}
          <button
            type="button"
            className="icon-only"
            aria-label={fullscreen ? 'Exit full screen' : 'Enter full screen'}
            onClick={toggleFullscreen}
          >
            {fullscreen ? '⤡' : '⤢'}
          </button>
        </div>
      </header>

      {/* FULLSCREEN TACTICAL MAP WORKSPACE */}
      <div className="op-workspace" id="desk">
        <Suspense fallback={<p className="map-loading">Loading Singapore tactical grid…</p>}>
          <SectorMap
            world={world}
            selected={unit.id}
            selectedIncident={cardOpen ? current?.id : undefined}
            onSelect={(id) => {
              selectUnit(id);
              setUnitsDrawerOpen(true);
              const found = world.units.find((u) => u.id === id);
              if (found) flyTo(found.position);
            }}
            onSelectIncident={(id) => {
              const inc = world.incidents.find((item) => item.id === id);
              if (inc) openIncident(inc, 'info');
            }}
            focusTarget={focusTarget}
            unitBubbles={unitBubbles}
          />
        </Suspense>

        {/* TOP-LEFT COMPACT STATS HUD */}
        <aside className="op-stats-card" aria-label="Shift statistics">
          <div>
            <span>RESOLVED</span>
            <strong>{score.resolved}</strong>
          </div>
          <div>
            <span>FAILED</span>
            <strong className={score.failed > 0 ? 'bad' : ''}>{score.failed}</strong>
          </div>
          <div>
            <span>SCORE</span>
            <strong className="accent">{Math.round(score.total)}</strong>
          </div>
          <div className="fleet-mini">
            {(['police', 'fire', 'ambulance'] as const).map((group) => {
              const team = world.units.filter((r) => department(r.type) === group);
              const avail = team.filter((r) => r.status === 'available').length;
              return (
                <span key={group} className={`dot-${group}`} title={`${group}: ${avail}/${team.length} ready`}>
                  {group === 'police' ? 'P' : group === 'fire' ? 'F' : 'M'} {avail}/{team.length}
                </span>
              );
            })}
          </div>
        </aside>

        {/* SELECTED UNIT & HQ DETAIL CARD */}
        {unit && (
          <aside
            className={`op-unit-hq-card dept-${department(unit.type)}`}
            aria-label="Selected unit and headquarters"
          >
            <div className="uhq-head">
              <span className="uhq-kicker">SELECTED UNIT · {unit.agency}</span>
              <span className={`uhq-pill status-${unit.status}`}>
                {unit.status === 'available'
                  ? 'READY'
                  : unit.status === 'en_route'
                    ? `EN ROUTE · ${Math.ceil(unit.etaMs / 1000)}s`
                    : 'ON SCENE'}
              </span>
            </div>
            <div className="uhq-hero">
              <div className={`uhq-portrait dept-${department(unit.type)}`}>
                <img
                  src={'/art/' + unit.type + '-portrait.webp'}
                  alt={unitNames[unit.type]}
                />
              </div>
              <div className="uhq-identity">
                <strong>{unit.id}</strong>
                <span>{unitNames[unit.type]}</span>
                <div className="uhq-base-row">
                  <img
                    src={'/art/' + department(unit.type) + '-station-badge.webp'}
                    alt=""
                  />
                  <div>
                    <small>HQ STATION</small>
                    <b>{unit.base}</b>
                  </div>
                </div>
              </div>
            </div>
            <div className="uhq-actions">
              <button
                type="button"
                onClick={() => flyTo(unit.position)}
              >
                <Icon name="follow" />
                Locate
              </button>
              {unit.status === 'available' ? (
                <button
                  type="button"
                  className="primary-act"
                  disabled={busy || !running || !activeIncident || !knownLocation}
                  title={
                    !knownLocation
                      ? 'Confirm incident location before dispatching'
                      : `Dispatch ${unit.id}`
                  }
                  onClick={() => dispatchUnitTo(unit.id)}
                >
                  <Icon name="dispatch" />
                  Dispatch
                </button>
              ) : (
                <button
                  type="button"
                  className="recall-act"
                  disabled={busy || !running}
                  onClick={() =>
                    send({
                      type: 'recall',
                      unit: unit.id,
                      incident: unit.incidentId,
                    })
                  }
                >
                  Recall
                </button>
              )}
            </div>
          </aside>
        )}

        {/* BOTTOM-CENTER ALERT DOCK (Pulsing NEW CALL & NEW INCIDENT) */}
        <div className="op-alert-dock">
          {queuedCalls.length > 0 && (
            <button
              type="button"
              className="alert-beacon call-beacon"
              onClick={() => answerCall(queuedCalls[0])}
            >
              <span className="beacon-ring" aria-hidden="true" />
              <span className="beacon-circle">
                <Icon name="answer-call" />
              </span>
              <strong>
                NEW CALL {queuedCalls.length > 1 ? `×${queuedCalls.length}` : ''}
              </strong>
            </button>
          )}
          {needsDispatchCalls.length > 0 && (
            <button
              type="button"
              className="alert-beacon incident-alert"
              onClick={() => openIncident(needsDispatchCalls[0], 'info')}
            >
              <span className="beacon-circle">!</span>
              <strong>
                DISPATCH NEEDED{' '}
                {needsDispatchCalls.length > 1
                  ? `×${needsDispatchCalls.length}`
                  : ''}
              </strong>
            </button>
          )}
        </div>

        {/* BOTTOM-LEFT COLLAPSIBLE UNITS DRAWER */}
        <section
          className={`op-drawer left ${unitsDrawerOpen ? 'open' : ''}`}
          aria-label="Units drawer"
        >
          <button
            type="button"
            className="drawer-tab"
            onClick={() => setUnitsDrawerOpen((v) => !v)}
          >
            <span>UNITS</span>
            <em>
              {availableUnits.length}/{world.units.length}
            </em>
          </button>
          {unitsDrawerOpen && (
            <div className="drawer-body">
              <div className="drawer-filters">
                {(['all', 'police', 'fire', 'ambulance'] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    aria-pressed={unitFilter === g}
                    onClick={() => setUnitFilter(g)}
                  >
                    {g === 'all' ? 'ALL' : g === 'ambulance' ? 'MED' : g.toUpperCase()}
                  </button>
                ))}
              </div>
              <div className="unit-list">
                {world.units
                  .filter(
                    (row) => unitFilter === 'all' || department(row.type) === unitFilter,
                  )
                  .map((row) => {
                    const dept = department(row.type);
                    const isSelected = row.id === unit.id;
                    return (
                      <div
                        key={row.id}
                        className={`op-unit-row dept-${dept} ${isSelected ? 'selected' : ''}`}
                      >
                        <button
                          type="button"
                          className="op-unit-main"
                          onClick={() => {
                            selectUnit(row.id);
                            flyTo(row.position);
                          }}
                        >
                          <span className={`dept-badge dept-${dept}`}>
                            <img src={'/art/' + row.type + '-portrait.webp'} alt="" />
                          </span>
                          <span className="op-unit-info">
                            <b>
                              {row.id} <small>{unitNames[row.type]}</small>
                            </b>
                            <em className={`status-${row.status}`}>
                              {row.status === 'available'
                                ? 'READY'
                                : row.status === 'en_route'
                                  ? `ON WAY · ${Math.ceil(row.etaMs / 1000)}s`
                                  : 'ON SITE'}
                            </em>
                          </span>
                        </button>
                        {row.status === 'available' ? (
                          <button
                            type="button"
                            className="op-unit-act send"
                            disabled={busy || !running || !activeIncident || !knownLocation}
                            title={
                              !knownLocation
                                ? 'Confirm incident location first'
                                : `Dispatch ${row.id}`
                            }
                            onClick={() => dispatchUnitTo(row.id)}
                          >
                            SEND
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="op-unit-act recall"
                            disabled={busy || !running}
                            onClick={() =>
                              send({
                                type: 'recall',
                                unit: row.id,
                                incident: row.incidentId,
                              })
                            }
                          >
                            RECALL
                          </button>
                        )}
                      </div>
                    );
                  })}
              </div>
            </div>
          )}
        </section>

        {/* BOTTOM-RIGHT COLLAPSIBLE INCIDENTS DRAWER */}
        <section
          className={`op-drawer right ${incidentsDrawerOpen ? 'open' : ''}`}
          aria-label="Incidents drawer"
        >
          <button
            type="button"
            className="drawer-tab"
            onClick={() =>
              setIncidentsDrawerOpen((v) => {
                if (!v) setCardOpen(false);
                return !v;
              })
            }
          >
            <span>INCIDENTS</span>
            <em>{world.incidents.length}</em>
          </button>
          {incidentsDrawerOpen && (
            <div className="drawer-body">
              <div className="incident-list">
                {world.incidents.map((item, i) => {
                  const closed = item.closedAtMs !== undefined;
                  const urgent = !closed && item.remainingMs <= 40000;
                  return (
                    <button
                      type="button"
                      key={item.id}
                      className={`op-inc-row kind-${item.kind} ${
                        cardOpen && item.id === current?.id ? 'selected' : ''
                      } ${closed ? 'closed' : ''}`}
                      onClick={() => openIncident(item)}
                    >
                      <span className="inc-chan">{item.channel}</span>
                      <span className="inc-meta">
                        <b>
                          {item.knowledge.location?.label ??
                            `Call ${String(i + 1).padStart(2, '0')} · Unconfirmed`}
                        </b>
                        <small>{item.status.replaceAll('_', ' ')}</small>
                      </span>
                      <span className={`inc-time ${urgent ? 'urgent' : ''}`}>
                        {closed
                          ? item.status === 'resolved'
                            ? 'DONE'
                            : 'FAIL'
                          : formatCountdown(item.remainingMs)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* RIGHT-SIDE FLOATING INCIDENT / INCOMING CALL CARD (INFO | DIALOGUE | ON SITE) */}
        {cardOpen && current && (
          <aside className="op-incident-card" aria-label="Active incident panel">
            <div className="op-panel-head">
              <span>{cardTab === 'dialogue' ? 'LIVE DISPATCH CHANNEL' : cardTab === 'info' ? 'INCIDENT INTEL' : 'ON-SCENE COMMAND'}</span>
              <button
                type="button"
                className="card-close"
                aria-label="Close incident card"
                onClick={() => setCardOpen(false)}
              >
                ×
              </button>
            </div>
            <div className="card-tabs">
              {(['info', 'dialogue', 'onsite'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={cardTab === t}
                  onClick={() => setCardTab(t)}
                >
                  {t === 'info'
                    ? 'INFO'
                    : t === 'dialogue'
                      ? 'DIALOGUE'
                      : `ON SITE (${assignedUnits.length})`}
                </button>
              ))}
            </div>

            <div className="card-header">
              <div>
                <span className={`chan-pill ch-${current.channel}`}>
                  {current.channel} LINE
                </span>
                <h2>
                  {current.call === 'queued'
                    ? 'INCOMING EMERGENCY CALL'
                    : kindLabels[current.kind]}
                </h2>
              </div>
              {current.closedAtMs === undefined && (
                <div
                  className={`card-timer ${
                    current.remainingMs <= 40000 ? 'urgent' : ''
                  }`}
                >
                  <small>TIME LEFT</small>
                  <b>{formatCountdown(current.remainingMs)}</b>
                </div>
              )}
            </div>

            {cardTab === 'dialogue' && (
              <div className="card-body dialogue-body">
                <div className="call-controls">
                  <button
                    type="button"
                    className={
                      current.call === 'active' ? 'hold-btn' : 'answer-btn'
                    }
                    disabled={
                      busy ||
                      !running ||
                      !activeIncident ||
                      current.call === 'ended'
                    }
                    onClick={() => {
                      const hold = current.call === 'active';
                      if (
                        send({
                          type: 'call',
                          incident: current.id,
                          action: hold ? 'hold' : 'answer',
                        })
                      ) {
                        if (hold) handset.current?.stop();
                        else handset.current?.pickup();
                      }
                    }}
                  >
                    <Icon name="answer-call" />
                    {current.call === 'active'
                      ? 'Hold Call'
                      : current.call === 'held'
                        ? 'Resume Call'
                        : current.call === 'ended' || !activeIncident
                          ? 'Call Ended'
                          : 'Answer Call'}
                  </button>
                  <span className="fact-progress">
                    Intel {current.knowledge.facts.length}/{current.essentialFactCount}
                  </span>
                </div>

                <VoiceChannel
                  handset={handset}
                  notes={notes}
                  key={`${shiftKey}-${current.id}`}
                  call={current}
                  units={world.units}
                  shift={shift}
                  refresh={() => setWorld(shift.snapshot())}
                  startClock={() => setRate((r) => r || 1)}
                />
              </div>
            )}

            {cardTab === 'info' && (
              <div className="card-body info-body">
                <div className={`intervention-banner kind-${current.kind}`}>
                  {kindAdvice[current.kind]}
                </div>

                <div className="address-box">
                  <small>CONFIRMED ADDRESS</small>
                  {current.knowledge.location ? (
                    <strong>{current.knowledge.location.label}</strong>
                  ) : (
                    <p className="unconfirmed">
                      Location unconfirmed — switch to <b>DIALOGUE</b> and ask
                      the caller where they are.
                    </p>
                  )}
                </div>

                <div className="intel-checklist">
                  <small>
                    VERIFIED INTEL ({current.knowledge.facts.length}/
                    {current.essentialFactCount})
                  </small>
                  {current.knowledge.facts.length === 0 ? (
                    <p className="muted">No facts confirmed yet.</p>
                  ) : (
                    <ul>
                      {current.knowledge.facts.map((f) => (
                        <li key={f.id}>✓ {f.text}</li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="quick-dispatch">
                  <small>QUICK DISPATCH</small>
                  {!knownLocation ? (
                    <p className="muted">
                      Verify location first to unlock unit dispatch.
                    </p>
                  ) : (
                    <div className="quick-dispatch-grid">
                      {availableUnits.slice(0, 6).map((u) => (
                        <button
                          key={u.id}
                          type="button"
                          className={`qd-btn dept-${department(u.type)}`}
                          disabled={busy || !running || !activeIncident}
                          onClick={() => dispatchUnitTo(u.id, current)}
                        >
                          <b>{u.id}</b>
                          <span>{unitNames[u.type]}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {cardTab === 'onsite' && (
              <div className="card-body onsite-body">
                {current.workProgress !== undefined && (
                  <div className="work-progress-box">
                    <div className="wp-head">
                      <span>ON-SCENE RESOLUTION</span>
                      <b>{Math.round(current.workProgress * 100)}%</b>
                    </div>
                    <div className="wp-track">
                      <span
                        style={{
                          width: `${Math.round(current.workProgress * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                )}

                {assignedUnits.length === 0 ? (
                  <p className="muted">
                    No units assigned yet. Dispatch crews from INFO or the UNITS
                    drawer.
                  </p>
                ) : (
                  <div className="assigned-list">
                    {assignedUnits.map((u) => (
                      <div key={u.id} className={`assigned-row dept-${department(u.type)}`}>
                        <div>
                          <b>
                            {u.id} · {unitNames[u.type]}
                          </b>
                          <small>
                            {u.status === 'en_route'
                              ? `En route · ETA ${Math.ceil(u.etaMs / 1000)}s`
                              : 'On scene — handling incident'}
                          </small>
                        </div>
                        <button
                          type="button"
                          className="op-unit-act recall"
                          disabled={busy || !running}
                          onClick={() =>
                            send({
                              type: 'recall',
                              unit: u.id,
                              incident: current.id,
                            })
                          }
                        >
                          Recall
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </aside>
        )}
      </div>

      {/* SHIFT DEBRIEF MODAL */}
      {!running && (
        <div className="op-debrief-backdrop" role="dialog" aria-modal="true">
          <section className="op-debrief-modal">
            <header>
              <div>
                <small>SHIFT COMPLETE</small>
                <h2>OPERATOR EVALUATION</h2>
              </div>
              <div className={`grade-badge grade-${gradeFor(score.total)}`}>
                {gradeFor(score.total)}
              </div>
            </header>

            <div className="debrief-summary">
              <div>
                <span>TOTAL SCORE</span>
                <strong>{Math.round(score.total)} / 100</strong>
              </div>
              <div>
                <span>RESOLVED</span>
                <strong className="good">{score.resolved}</strong>
              </div>
              <div>
                <span>FAILED</span>
                <strong className={score.failed > 0 ? 'bad' : ''}>
                  {score.failed}
                </strong>
              </div>
              <div>
                <span>PENDING</span>
                <strong>{score.pending}</strong>
              </div>
            </div>

            <div className="debrief-incidents">
              {score.incidentScores.map((row) => (
                <div key={row.incidentId} className="debrief-row">
                  <div className="debrief-row-head">
                    <b>{row.incidentId}</b>
                    <span>{Math.round(row.total)} / 100</span>
                  </div>
                  <div className="debrief-bars">
                    {(
                      [
                        ['Response', row.points.responseTime, 25],
                        ['Dispatch', row.points.dispatchAccuracy, 20],
                        ['Intel', row.points.informationGathering, 15],
                        ['Resources', row.points.resourceManagement, 10],
                        ['Resolution', row.points.resolution, 25],
                      ] as const
                    ).map(([label, val, max]) => (
                      <div key={label} className="mini-bar">
                        <span>{label}</span>
                        <div>
                          <i style={{ width: `${Math.round((val / max) * 100)}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <footer>
              <button
                type="button"
                className="primary-btn large"
                onClick={() => replace(createShift())}
              >
                Start New Shift
              </button>
            </footer>
          </section>
        </div>
      )}
    </main>
  );
}
