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
import { liveCaller } from './liveCaller';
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
  const answered = call.call === 'active';
  const resolved = call.status === 'resolved';
  const [notesOpen, showNotes] = useState(false);
  const [channel, setChannel] = useState<Channel>('caller');
  const [liveAvailable, available] = useState(true);
  const [live, setLive] = useState(true);
  const [muted, mute] = useState(false);
  const [entries, setEntries] = useState<Entry[]>(() =>
    answered
      ? [{ who: names.caller, channel: 'caller', text: lines.opening[1] }]
      : [],
  );

  const [stage, setStage] = useState<Stage>('idle');
  const [error, report] = useState('');

  const turn = useRef<AbortController | null>(null);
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
        { who: names.caller, channel: 'caller', text: lines.opening[1] },
      ]);
    }
  }, [answered, live]);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [entries, channel, notesOpen]);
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

  function cancel() {
    turn.current?.abort();
    turn.current = null;
    audio.current?.abort();
    stopMic.current = null;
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
  function connectCaller(resume: boolean) {
    cancel();
    const controller = new AbortController();
    turn.current = controller;
    setStage('connecting');
    const current = shift.snapshot().incidents[0];
    const options = {
      signal: controller.signal,
      resume,
      known: current.knowledge.facts.map((f) => f.id),
      history: entries
        .filter((e) => e.channel === 'caller')
        .slice(-8)
        .map((e) => e.who + ': ' + e.text.slice(0, 250))
        .join('\n'),
      connected: () => setStage('listening'),
      transcript: (operator: boolean, text: string) =>
        setEntries((old) => [
          ...old,
          { who: operator ? 'Control' : names.caller, channel: 'caller', text },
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
    if (live && next === 'caller')
      connectCaller(entries.some((e) => e.channel === 'caller'));
  }
  function respond(intent: string, text: string) {
    const line = respondToCase(shift, call.id, channel, intent, text);
    setEntries((old) => [
      ...old,
      { who: 'Control', text, channel },
      { who: names[channel], text: lines[line][1], channel },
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
  const status = {
    idle: 'Ready',
    connecting: 'Connecting microphone…',
    listening: 'Live · speak to the caller',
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
                {c === 'caller' ? '995 · Caller' : 'Radio · F-06/M-03'}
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
              {live && <span role="status">{status}</span>}
              <div className="voice-actions">
                {inputOptions}
                {live && channel === 'caller' && stage === 'idle' && (
                  <button
                    onClick={() =>
                      connectCaller(entries.some((e) => e.channel === 'caller'))
                    }
                  >
                    Connect caller
                  </button>
                )}
                {live && channel === 'crew' && (
                  <button
                    disabled={!['idle', 'recording'].includes(stage)}
                    onClick={() => void transmit()}
                  >
                    {stage === 'recording' ? 'Stop & transmit' : 'Talk · Space'}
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
