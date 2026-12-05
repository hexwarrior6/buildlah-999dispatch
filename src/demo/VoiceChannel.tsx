import {
  useEffect,
  useRef,
  useState,
  useImperativeHandle,
  type Ref,
  type ReactNode,
} from 'react';
import type { Shift } from '../session/shift';
import type { IncidentView, UnitView } from '../simulation';
import { nextCallHint, respondToCase, type Channel, type Line } from './case';
import { demoRequest, playLine, recordTurn } from './media';
import { liveCaller, type LiveSessionHandle } from './liveCaller';
import lines from './lines.json';

type Entry = { who: string; text: string; channel: Channel };
type Stage =
  | 'idle'
  | 'permission'
  | 'recording'
  | 'transcribing'
  | 'replying'
  | 'connecting'
  | 'listening';
const names = { caller: 'Nur Aina', crew: 'Response group' };
export function VoiceChannel({
  shift,
  call,
  units,
  refresh,
  startClock,
  notes,
  handset,
}: {
  shift: Shift;
  call: IncidentView;
  units: readonly UnitView[];
  refresh(): void;
  startClock(): void;
  notes: ReactNode;
  handset: Ref<{ pickup(): void; stop(): void }>;
}) {
  const callerName = call.callerName || 'Caller';
  const openingText = call.knowledge.opening || lines.opening[1];
  const isFirstCase = call.scenarioId === 'toa-payoh-fire';
  const answered = call.call === 'active';
  const resolved = call.status === 'resolved';
  const [notesOpen, showNotes] = useState(false);
  const [channel, setChannel] = useState<Channel>('caller');
  const [liveAvailable, available] = useState(true);
  const [live, setLive] = useState(true);
  const [muted, mute] = useState(false);
  const [entries, setEntries] = useState<Entry[]>(() =>
    answered
      ? [{ who: callerName, channel: 'caller', text: openingText }]
      : [],
  );

  const [stage, setStage] = useState<Stage>('idle');
  const [interim, setInterim] = useState<{
    operator: boolean;
    text: string;
    channel: Channel;
  } | null>(null);
  const [shownWords, setShownWords] = useState(0);
  const [activity, setActivity] = useState<{
    userLevel: number;
    aiSpeaking: boolean;
  }>({ userLevel: 0, aiSpeaking: false });
  const [error, report] = useState('');

  const turn = useRef<AbortController | null>(null);
  const liveHandle = useRef<LiveSessionHandle | null>(null);
  const announcedUnits = useRef(new Set<string>());
  const audio = useRef<AbortController | null>(null);
  const stopMic = useRef<(() => void) | null>(null);
  const log = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/voice/demo/status', { signal: controller.signal })
      .then((r) => r.json())
      .then((v) => {
        if (!controller.signal.aborted && v.live !== true) offline();
      })
      .catch(() => {
        if (!controller.signal.aborted) offline();
      });
    function offline() {
      cancel();
      available(false);
      setLive(false);
    }
    return () => {
      controller.abort();
      turn.current?.abort();
      audio.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (!answered) cancel();
    if (answered && !live && !entries.some((e) => e.channel === 'caller')) {
      setEntries((old) => [
        ...old,
        { who: callerName, channel: 'caller', text: openingText },
      ]);
    }
  }, [answered, live]);
  // Smooth word-by-word streaming reveal synced with live voice playback
  useEffect(() => {
    if (!interim) {
      setShownWords(0);
      return;
    }
    const words = interim.text.split(/\s+/).filter(Boolean);
    if (interim.operator) {
      setShownWords(words.length);
      return;
    }
    if (shownWords >= words.length) return;
    const timer = window.setInterval(() => {
      setShownWords((n) => {
        if (n >= words.length) {
          window.clearInterval(timer);
          return n;
        }
        return n + 1;
      });
    }, 85);
    return () => window.clearInterval(timer);
  }, [interim, shownWords]);

  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [entries, interim, shownWords, channel, notesOpen]);
  useEffect(() => {
    if (resolved) {
      cancel();
      setEntries((old) => [
        ...old,
        { who: names.crew, text: lines.complete[1], channel: 'crew' },
      ]);
      read('complete');
    }
  }, [resolved]);

  useEffect(() => {
    const assigned = units.filter(
      (u) => u.status !== 'available' && u.incidentId === call.id,
    );
    const newlyDispatched = assigned.filter(
      (u) => !announcedUnits.current.has(u.id),
    );
    if (newlyDispatched.length === 0) return;
    for (const u of newlyDispatched) announcedUnits.current.add(u.id);
    if (channel === 'caller' && liveHandle.current && stage === 'listening') {
      const summary = newlyDispatched
        .map((u) =>
          u.status === 'en_route'
            ? `${u.id} (${u.type.replaceAll('_', ' ')}, ETA ${Math.ceil(u.etaMs / 1000)}s)`
            : `${u.id} (${u.type.replaceAll('_', ' ')}, on scene)`,
        )
        .join(', ');
      liveHandle.current.sendContextEvent(
        `[DISPATCH UPDATE: Control just dispatched ${summary} to your location. React briefly with natural relief.]`,
      );
    }
  }, [units, call.id, channel, stage]);

  function cancel() {
    turn.current?.abort();
    turn.current = null;
    liveHandle.current = null;
    audio.current?.abort();
    stopMic.current = null;
    setInterim(null);
    setActivity({ userLevel: 0, aiSpeaking: false });
    setStage('idle');
    report('');
  }
  function read(line: Line) {
    audio.current?.abort();
    if (muted || !live) return;
    const playback = new AbortController();
    audio.current = playback;
    void playLine(line, playback.signal).catch(() => {
      if (!playback.signal.aborted)
        report('Audio unavailable. The reply is in the transcript.');
    });
  }
  function executeRadioDispatch(req: {
    unitIds: string[];
    unitTypes: string[];
    medicalNote: boolean;
  }): { ok: boolean; summary: string } {
    const snap = shift.snapshot();
    const incident = snap.incidents.find((inc) => inc.id === call.id);
    if (!incident || incident.closedAtMs !== undefined) {
      return { ok: false, summary: 'Incident is already closed.' };
    }
    if (!incident.knowledge.location) {
      return {
        ok: false,
        summary:
          'Cannot dispatch yet — caller location has not been confirmed. Ask the caller for their location first.',
      };
    }

    const available = snap.units.filter((u) => u.status === 'available');
    const chosen: string[] = [];

    // 1. Match explicit callsigns requested
    for (const rawId of req.unitIds) {
      const norm = rawId.trim().toUpperCase();
      const match = available.find((u) => u.id.toUpperCase() === norm);
      if (match && !chosen.includes(match.id)) chosen.push(match.id);
    }

    // 2. Match requested unit types
    for (const rawType of req.unitTypes) {
      const match = available.find(
        (u) => u.type === rawType && !chosen.includes(u.id),
      );
      if (match) chosen.push(match.id);
    }

    // 3. Fallback: if Control said "send both" / "send crews" without naming types, pick ideal units for incident kind
    if (chosen.length === 0) {
      const defaultsByKind: Record<string, string[]> = {
        fire: ['fire', 'ambulance'],
        medical: ['ambulance'],
        traffic_accident: ['traffic_police', 'ambulance'],
        crime: ['police'],
        rescue: ['rescue', 'red_rhino'],
        public_safety: ['police'],
      };
      const wanted = defaultsByKind[incident.kind] ?? ['police', 'ambulance'];
      for (const t of wanted) {
        const match = available.find(
          (u) => u.type === t && !chosen.includes(u.id),
        );
        if (match) chosen.push(match.id);
      }
    }

    if (chosen.length === 0) {
      return {
        ok: false,
        summary: 'No matching units are currently available to dispatch.',
      };
    }

    const medicalAlert =
      req.medicalNote &&
      incident.knowledge.facts.some((f) => f.id === 'breathing');
    const dispatched: string[] = [];
    for (const unitId of chosen) {
      const res = shift.submit({
        type: 'dispatch',
        incident: incident.id,
        unit: unitId,
        ...(medicalAlert ? { breathingReport: true } : {}),
      });
      if (res.ok) {
        const after = shift.snapshot().units.find((u) => u.id === unitId);
        const eta =
          after && after.status === 'en_route'
            ? `ETA ${Math.ceil(after.etaMs / 1000)}s`
            : 'rolling';
        dispatched.push(`${unitId} (${eta})`);
      }
    }

    if (dispatched.length === 0) {
      return {
        ok: false,
        summary: 'Dispatch was rejected by the command engine.',
      };
    }

    refresh();
    startClock();
    return {
      ok: true,
      summary: `Dispatched ${dispatched.join(' and ')} to ${incident.knowledge.location.label}${medicalAlert ? ' with medical breathing alert relayed to medics' : ''}.`,
    };
  }

  function connectLive(mode: 'caller' | 'radio', resume: boolean) {
    cancel();
    const controller = new AbortController();
    turn.current = controller;
    setStage('connecting');
    const snap = shift.snapshot();
    const current = snap.incidents.find((inc) => inc.id === call.id) ?? call;
    const factIds = [
      ...new Set([
        ...current.knowledge.facts.map((f) => f.id),
        ...current.availableQuestions.map((q) => q.factId),
      ]),
    ];
    const targetChannel: Channel = mode === 'radio' ? 'crew' : 'caller';
    const options = {
      signal: controller.signal,
      mode,
      scenarioId: current.scenarioId,
      factIds,
      radioContext:
        mode === 'radio'
          ? {
              incidentLabel:
                current.knowledge.location?.label ?? 'Unconfirmed location',
              locationConfirmed: Boolean(current.knowledge.location),
              availableUnits: snap.units
                .filter((u) => u.status === 'available')
                .map((u) => ({ id: u.id, type: u.type })),
              assignedUnits: snap.units
                .filter(
                  (u) => u.status !== 'available' && u.incidentId === current.id,
                )
                .map((u) => ({ id: u.id, type: u.type, status: u.status })),
              knownFacts: current.knowledge.facts.map((f) => f.text),
            }
          : undefined,
      resume,
      known: current.knowledge.facts.map((f) => f.id),
      history: entries
        .filter((e) => e.channel === targetChannel)
        .slice(-8)
        .map((e) => e.who + ': ' + e.text.slice(0, 250))
        .join('\n'),
      onHandle: (handle: LiveSessionHandle) => {
        liveHandle.current = handle;
      },
      onInterim: (operator: boolean, text: string) => {
        if (!text) {
          setInterim(null);
          setShownWords(0);
          return;
        }
        setInterim((prev) => {
          if (!prev || prev.operator !== operator || prev.channel !== targetChannel) {
            setShownWords(operator ? text.split(/\s+/).length : 1);
          }
          return { operator, text, channel: targetChannel };
        });
      },
      onActivity: (next: { userLevel: number; aiSpeaking: boolean }) => {
        setActivity(next);
      },
      connected: () => setStage('listening'),
      transcript: (operator: boolean, text: string) =>
        setEntries((old) => [
          ...old,
          {
            who: operator
              ? 'Control'
              : mode === 'radio'
                ? 'Field Radio'
                : callerName,
            channel: targetChannel,
            text,
          },
        ]),
      fact: (id: string) => {
        const result = shift.submit({
          type: 'disclose',
          incident: call.id,
          fact: id,
        });
        if (result.ok) refresh();
        return result.ok;
      },
      onDispatchRequest: executeRadioDispatch,
      failed: (message: string) => {
        if (turn.current === controller) {
          cancel();
          report(message);
        }
      },
    };
    void liveCaller(options).catch(() =>
      options.failed(
        'Live audio unavailable. Retry or choose dialogue options.',
      ),
    );
  }
  function connectCaller(resume: boolean) {
    connectLive('caller', resume);
  }
  useImperativeHandle(handset, () => ({
    pickup() {
      cancel();
      showNotes(false);
      setChannel('caller');
      if (live) connectCaller(call.call === 'held');
    },
    stop: cancel,
  }));
  function tune(next: Channel) {
    if (next === channel && !notesOpen) return;
    cancel();
    setChannel(next);
    if (live && answered) {
      connectLive(
        next === 'crew' ? 'radio' : 'caller',
        entries.some((e) => e.channel === next),
      );
    }
  }
  function respond(intent: string, text: string) {
    if (!isFirstCase && channel === 'caller') {
      const result = shift.submit({
        type: 'disclose',
        incident: call.id,
        fact: intent,
      });
      if (result.ok) {
        const updated = shift
          .snapshot()
          .incidents.find((inc) => inc.id === call.id);
        const disclosed = updated?.knowledge.facts.find((f) => f.id === intent);
        setEntries((old) => [
          ...old,
          { who: 'Control', text, channel },
          {
            who: callerName,
            text: disclosed?.text ?? 'Confirmed.',
            channel,
          },
        ]);
        refresh();
      }
      return;
    }
    if (!isFirstCase && channel === 'crew') {
      if (intent === 'status') {
        const avail = units.filter((u) => u.status === 'available').length;
        setEntries((old) => [
          ...old,
          { who: 'Control', text, channel },
          {
            who: 'Field Radio',
            text: `${avail} units standing by and ready for dispatch.`,
            channel,
          },
        ]);
        return;
      }
      const res = executeRadioDispatch({
        unitIds: [],
        unitTypes: [],
        medicalNote: intent === 'dispatch_medical',
      });
      setEntries((old) => [
        ...old,
        { who: 'Control', text, channel },
        { who: 'Field Radio', text: res.summary, channel },
      ]);
      return;
    }
    const line = respondToCase(shift, call.id, channel, intent, text);
    setEntries((old) => [
      ...old,
      { who: 'Control', text, channel },
      { who: channel === 'caller' ? callerName : names.crew, text: lines[line][1], channel },
    ]);
    refresh();
    if (line === 'rolling' || line === 'medicalReadback') startClock();
    read(line);
  }
  async function transmit() {
    if (stopMic.current) {
      stopMic.current();
      stopMic.current = null;
      return;
    }
    if (turn.current || !answered || !live || channel !== 'crew') return;
    audio.current?.abort();
    const controller = new AbortController();
    const { signal } = controller;
    turn.current = controller;
    report('');
    try {
      setStage('permission');
      const clip = await recordTurn(signal, (stop) => {
        stopMic.current = stop;
        setStage('recording');
      });
      signal.throwIfAborted();
      stopMic.current = null;
      setStage('transcribing');
      const response = await demoRequest('transcribe', clip, clip.type, signal);
      const { text } = await response.json();
      signal.throwIfAborted();
      if (!text)
        throw new Error('No speech detected. Repeat your transmission.');
      setStage('replying');
      const history = entries
        .filter((e) => e.channel === channel)
        .slice(-4)
        .map((e) => e.who + ': ' + e.text)
        .join('\n');
      const result = await demoRequest(
        'intent',
        JSON.stringify({ channel, text, history }),
        'application/json',
        signal,
      );
      const { intent } = await result.json();
      signal.throwIfAborted();
      if (shift.snapshot().incidents[0]?.call === 'active')
        respond(intent, text);
    } catch (err) {
      if (!signal.aborted)
        report(
          err instanceof Error && err.name !== 'NotAllowedError'
            ? err.message
            : 'Microphone unavailable. Choose dialogue options to continue.',
        );
    } finally {
      if (turn.current === controller) {
        turn.current = null;
        stopMic.current = null;
        setStage('idle');
      }
    }
  }
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      const target = event.target as HTMLElement;
      if (
        !live ||
        notesOpen ||
        channel !== 'crew' ||
        event.code !== 'Space' ||
        event.repeat ||
        target.closest('input, textarea, select, button, a, [contenteditable]')
      )
        return;
      event.preventDefault();
      void transmit();
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  });
  const liveStatusText =
    stage === 'listening'
      ? activity.aiSpeaking
        ? channel === 'crew'
          ? 'Field Radio speaking… (speak to interrupt)'
          : `${callerName} speaking… (speak to interrupt)`
        : activity.userLevel > 0.14
          ? 'Control speaking…'
          : channel === 'crew'
            ? 'Live Radio · listening'
            : 'Live Call · listening'
      : {
          idle: 'Ready',
          connecting: 'Connecting Gemini Live…',
          listening: 'Live · listening',
          permission: 'Opening mic…',
          recording: 'Recording · tap to send',
          transcribing: 'Transcribing…',
          replying: 'Waiting for reply…',
        }[stage];
  const inputOptions = (
    <div className="voice-options">
      <label>
        <span className="visually-hidden">Input mode</span>
        <select
          value={live ? 'live' : 'choices'}
          onChange={(e) => {
            cancel();
            const enable = e.target.value === 'live';
            setLive(enable);
            if (enable && answered && channel === 'caller' && !notesOpen)
              connectCaller(entries.some((e) => e.channel === 'caller'));
          }}
        >
          <option value="choices">Dialogue choices</option>
          <option value="live" disabled={!liveAvailable}>
            Live voice
          </option>
        </select>
      </label>
      <button
        onClick={() => {
          audio.current?.abort();
          mute(!muted);
        }}
        type="button"
        hidden={!live || channel !== 'crew'}
        aria-pressed={muted}
      >
        {muted ? 'Unmute' : 'Mute'}
      </button>
    </div>
  );
  return (
    <section
      className={answered ? 'voice-channel connected' : 'voice-channel'}
      aria-label="Call and radio"
    >
      {answered && (
        <>
          <div className="voice-tabs">
            {(['caller', 'crew'] as const).map((c) => (
              <button
                key={c}
                aria-pressed={!notesOpen && channel === c}
                disabled={!answered || resolved}
                onClick={() => {
                  showNotes(false);
                  tune(c);
                }}
              >
                {c === 'caller'
                  ? `${call.channel} · ${callerName}`
                  : 'Radio · Units'}
              </button>
            ))}
            <button
              aria-pressed={notesOpen}
              onClick={() => {
                cancel();
                showNotes(true);
              }}
            >
              Case notes
            </button>
          </div>
          {notesOpen ? (
            <div className="voice-notes">{notes}</div>
          ) : (
            <>
              <div
                className="voice-log"
                ref={log}
                role="log"
                aria-label="Transmission log"
              >
                {entries
                  .filter((e) => e.channel === channel || resolved)
                  .map((entry, i) => (
                    <div
                      key={i}
                      className={
                        entry.who === 'Control' ? 'operator' : 'remote'
                      }
                    >
                      <b>{entry.who}</b>
                      <p>{entry.text}</p>
                    </div>
                  ))}
                {interim && interim.channel === channel && (
                  <div
                    className={
                      (interim.operator ? 'operator' : 'remote') + ' streaming'
                    }
                  >
                    <b>
                      {interim.operator
                        ? 'Control'
                        : channel === 'crew'
                          ? 'Field Radio'
                          : callerName}
                    </b>
                    <p>
                      {interim.operator
                        ? interim.text
                        : interim.text
                            .split(/\s+/)
                            .slice(0, Math.max(1, shownWords))
                            .join(' ')}
                      <span className="stream-cursor" aria-hidden="true" />
                    </p>
                  </div>
                )}
              </div>
            </>
          )}
          {!notesOpen && (
            <div className="voice-input">
              <span className="call-hint" id="call-hint">
                <strong>Hint</strong> {nextCallHint(call, channel, units)}
              </span>
              {!live && (
                <div className="dialogue-choices" aria-label="Dialogue choices">
                  {(channel === 'caller'
                    ? call.availableQuestions.map((q) => ({
                        text: q.prompt,
                        intent: q.factId,
                      }))
                    : [
                        { text: 'Report your status.', intent: 'status' },
                        {
                          text: 'Send both crews to the confirmed entrance.',
                          intent: 'dispatch',
                        },
                        ...(call.knowledge.facts.some(
                          (f) => f.id === 'breathing',
                        )
                          ? [
                              {
                                text: 'Send both crews. Tell the medics someone is struggling to breathe.',
                                intent: 'dispatch_medical',
                              },
                            ]
                          : []),
                      ]
                  ).map((choice) => (
                    <button
                      key={choice.intent}
                      onClick={() => respond(choice.intent, choice.text)}
                    >
                      {choice.text}
                    </button>
                  ))}
                </div>
              )}
              {live && (
                <div
                  className={
                    'voice-status-bar' +
                    (activity.aiSpeaking ? ' ai-speaking' : '') +
                    (activity.userLevel > 0.14 ? ' user-speaking' : '')
                  }
                  role="status"
                >
                  {stage === 'listening' && (
                    <span className="voice-wave" aria-hidden="true">
                      {[0.6, 1, 0.75, 0.9, 0.5].map((mul, idx) => (
                        <i
                          key={idx}
                          style={
                            activity.aiSpeaking
                              ? undefined
                              : {
                                  animation: 'none',
                                  height: `${Math.max(3, Math.round(activity.userLevel * 15 * mul))}px`,
                                }
                          }
                        />
                      ))}
                    </span>
                  )}
                  <span>{liveStatusText}</span>
                </div>
              )}
              <div className="voice-actions">
                {inputOptions}
                {live && stage === 'idle' && (
                  <button
                    onClick={() =>
                      connectLive(
                        channel === 'crew' ? 'radio' : 'caller',
                        entries.some((e) => e.channel === channel),
                      )
                    }
                  >
                    {channel === 'crew' ? 'Connect Radio' : 'Connect Caller'}
                  </button>
                )}
                {stage === 'permission' && (
                  <button onClick={cancel}>Cancel mic</button>
                )}
              </div>
            </div>
          )}
        </>
      )}
      {(!answered || notesOpen) && inputOptions}
      {resolved && (
        <p className="channel-result">
          {shift.hasBreathingReport(call.id)
            ? 'Case resolved · Medic Three received the patient report.'
            : 'Case resolved · Both crews reached the scene.'}
        </p>
      )}
      {error && (
        <p className="voice-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
