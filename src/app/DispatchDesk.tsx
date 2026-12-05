import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { openMicrophone } from '../audio/microphone';
import { loadShift, saveShift } from '../platform/saves';
import { createShift } from '../session/shift';
import type { Command } from '../session/commands';
import { scriptedDialogue, type Utterance } from '../npc/conversation';
import type { Channel } from '../communication/channel';

import { VoiceChannel } from '../demo/VoiceChannel';
import { DeskView, deskTabs, type DeskTab } from './DeskView';

const SectorMap = lazy(() => import('../map/SectorMap'));
const seconds = (ms: number) => Math.ceil(ms / 1000) + 's';

function Icon({ name }: { name: string }) {
  return (
    <svg className="icon" aria-hidden="true">
      <use href={'/art/dispatch-icons.svg#' + name} />
    </svg>
  );
}

const unitNames: Record<string, string> = {
  police: 'Patrol car',
  traffic_police: 'Traffic motorcycle',
  fire: 'Fire engine',
  ambulance: 'Ambulance',
  red_rhino: 'Light fire tender',
  rescue: 'Heavy rescue truck',
};
const department = (type: string) =>
  type.includes('police')
    ? 'police'
    : type === 'ambulance'
      ? 'ambulance'
      : 'fire';

export function DispatchDesk() {
  const handset = useRef<{ pickup(): void; stop(): void }>(null);
  const [frameIncident, frameLocation] = useState(false);
  const [shiftKey, resetVoice] = useState(0);
  const [shift, setShift] = useState(createShift);
  const [world, setWorld] = useState(shift.snapshot);
  const [selection, select] = useState('');
  const [message, notify] = useState('');
  const [busy, setBusy] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    const sync = () => setFullscreen(Boolean(document.fullscreenElement));
    sync();
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      notify('Full screen is unavailable in this browser window.');
    }
  }
  const current =
    world.incidents.find((item) => item.id === selection) ?? world.incidents[0];
  const running = world.phase === 'running';
  const activeIncident =
    current && !['failed', 'resolved'].includes(current.status);
  const [selectedUnit, selectUnit] = useState('');
  const [view, setView] = useState<DeskTab>('Dispatch');
  const [rate, setRate] = useState(0);
  const [line, setLine] = useState(0);
  useEffect(() => {
    if (!running || !rate || busy) return;
    const timer = window.setInterval(() => {
      shift.submit({ type: 'advance', milliseconds: 125 * rate });
      setWorld(shift.snapshot());
    }, 125);
    return () => window.clearInterval(timer);
  }, [shift, rate, running, busy]);
  const [filter, setFilter] = useState('all');
  const unit =
    world.units.find((row) => row.id === selectedUnit) ?? world.units[0];
  const knownLocation = current?.knowledge.location;
  const clock = new Date(Date.UTC(2025, 0, 13, 14, 27) + world.timeMs)
    .toISOString()
    .slice(11, 19);
  const score = shift.debrief();

  function send(command: Command) {
    const result = shift.submit(command);
    notify(result.ok ? '' : result.error.message);
    setWorld(shift.snapshot());
    return result.ok;
  }
  async function speak(address: Channel, utterance: Utterance) {
    setBusy(true);
    const result = await shift.speak(address, utterance, scriptedDialogue);
    setBusy(false);
    notify(result.message ?? '');
    setWorld(shift.snapshot());
  }
  function replace(next: ReturnType<typeof createShift>) {
    shift.closeChannel();
    setShift(next);
    frameLocation(false);
    resetVoice((key) => key + 1);
    setRate(0);
    setLine(0);
    setView('Dispatch');
    setWorld(next.snapshot());
    select('');
    notify('');
  }
  async function checkMic() {
    setBusy(true);
    try {
      const mic = await openMicrophone();
      try {
        notify('Microphone ready. Input check complete.');
      } finally {
        mic.close();
      }
    } catch {
      notify(
        'Microphone unavailable. Check browser permissions and input device.',
      );
    } finally {
      setBusy(false);
    }
  }
  async function persist(mode: 'save' | 'load') {
    setBusy(true);
    try {
      if (mode === 'load') replace(await loadShift());
      else await saveShift(shift);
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

  function dispatch(id: string) {
    if (current && knownLocation)
      void speak(
        { role: 'crew', incident: current.id, unit: id },
        { text: 'Respond to ' + knownLocation.label, training: 'dispatch' },
      );
  }

  const voiceCase = running && current && current.id === world.incidents[0]?.id;
  const inConversation = voiceCase && current.call === 'active';
  const notes = current && (
    <div className="case-notes">
      {current.knowledge.opening && (
        <blockquote>{current.knowledge.opening}</blockquote>
      )}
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
      {current.knowledge.facts.map((f) => (
        <p key={f.id}>{f.text}</p>
      ))}
    </div>
  );

  return (
    <main>
      <header className="topbar">
        <div className="brand">
          <img src="/art/dispatch-mark.svg" alt="" />
          <div>
            <h1>What’s Your Emergency?</h1>
          </div>
        </div>
        <nav aria-label="Desk panels">
          {deskTabs.map(([tab, icon]) => (
            <button
              key={tab}
              aria-pressed={view === tab}
              onClick={() => setView(tab)}
            >
              <Icon name={icon} />
              {tab}
            </button>
          ))}
        </nav>
        <div className="playback" aria-label="Playback speed">
          {[0, 1, 2, 4].map((n) => (
            <button
              key={n}
              disabled={!running}
              aria-label={n === 0 ? 'Pause clock' : 'Play at ' + n + '×'}
              aria-pressed={rate === n}
              onClick={() => setRate(n)}
            >
              {n < 2 ? <Icon name={n === 0 ? 'pause' : 'play'} /> : n + '×'}
            </button>
          ))}
          <button
            disabled={busy || !running || rate !== 0}
            aria-label="Advance 10s"
            title="Advance 10 seconds while paused"
            onClick={() => send({ type: 'advance', milliseconds: 10000 })}
          >
            +10s
          </button>
        </div>
        <div className="shift-clock">
          <span>SHIFT TIME</span>
          <b aria-label={clock}>
            {clock.split('').map((character, index) => (
              <span key={index} aria-hidden="true">
                {character}
              </span>
            ))}
          </b>
        </div>
        <button
          className="fullscreen"
          aria-label={fullscreen ? 'Exit full screen' : 'Enter full screen'}
          title={fullscreen ? 'Exit full screen' : 'Enter full screen'}
          onClick={toggleFullscreen}
        >
          <svg
            className="icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <path
              d={
                fullscreen
                  ? 'M4 9h5V4m11 5h-5V4M4 15h5v5m11-5h-5v5'
                  : 'M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5'
              }
            />
          </svg>
        </button>
      </header>
      <div className="workspace" id="desk">
        <Suspense fallback={<p>Loading sector map…</p>}>
          <SectorMap
            world={world}
            selected={unit.id}
            onSelect={selectUnit}
            frameIncident={frameIncident}
          />
        </Suspense>
        {view !== 'Dispatch' && (
          <DeskView
            view={view}
            world={world}
            score={score}
            close={() => setView('Dispatch')}
            openUnit={(id) => {
              selectUnit(id);
              setFilter('all');
              setView('Dispatch');
            }}
            openCall={(id) => {
              select(id);
              setLine(0);
              setView('Dispatch');
            }}
          />
        )}
        <aside className="left-rail">
          <section className="panel">
            <h2>
              <Icon name="follow" />
              Selected unit
            </h2>
            <div className="identity">
              <img
                src={'/art/' + unit.type + '-portrait.webp'}
                alt={unitNames[unit.type]}
              />
              <div>
                <strong>{unit.id}</strong>
                <small>{unitNames[unit.type]}</small>
                <span className="state">{unit.status.replace('_', ' ')}</span>
              </div>
            </div>
            <dl>
              <div>
                <dt>Agency</dt>
                <dd>{unit.agency}</dd>
              </div>
              <div>
                <dt>Base</dt>
                <dd>{unit.base}</dd>
              </div>
              <div>
                <dt>ETA</dt>
                <dd>
                  {unit.status === 'en_route' ? seconds(unit.etaMs) : '—'}
                </dd>
              </div>
            </dl>
          </section>
          <section className="panel" id="units" tabIndex={-1}>
            <h2>
              <Icon name="units" />
              Units <em>{world.units.length}</em>
            </h2>
            <div className="filters">
              {['all', 'police', 'fire', 'ambulance'].map((group) => (
                <button
                  key={group}
                  aria-label={'Filter ' + group}
                  aria-pressed={filter === group}
                  onClick={() => setFilter(group)}
                >
                  {group === 'all' ? (
                    'All'
                  ) : (
                    <Icon name={group === 'ambulance' ? 'medical' : group} />
                  )}
                </button>
              ))}
            </div>
            <div className="roster">
              {world.units
                .filter(
                  (row) => filter === 'all' || department(row.type) === filter,
                )
                .map((row) => (
                  <div
                    className={
                      'unit-row ' + (unit.id === row.id ? 'selected' : '')
                    }
                    key={row.id}
                  >
                    <button
                      className="unit-select"
                      onClick={() => selectUnit(row.id)}
                    >
                      <img src={'/art/' + row.type + '-portrait.webp'} alt="" />
                      <span>
                        <b>{row.id}</b>
                        <small>{row.status.replace('_', ' ')}</small>
                      </span>
                    </button>
                    {row.status === 'available' ? (
                      <button
                        className="send"
                        aria-label={'Dispatch ' + row.id}
                        disabled={
                          busy || !running || !activeIncident || !knownLocation
                        }
                        onClick={() => dispatch(row.id)}
                      >
                        <Icon name="dispatch" />
                      </button>
                    ) : (
                      <button
                        className="send"
                        aria-label={'Recall ' + row.id}
                        disabled={busy || !running}
                        onClick={() =>
                          send({
                            type: 'recall',
                            unit: row.id,
                            incident: row.incidentId,
                          })
                        }
                      >
                        <Icon name="reassign" />
                      </button>
                    )}
                  </div>
                ))}
            </div>
          </section>
        </aside>
        <aside className="right-rail">
          <section className="panel call-panel" aria-label="Core Channel">
            <h2>
              <Icon name="radio" />
              Core Channel{' '}
              <span>{current?.call.replaceAll('_', ' ') ?? 'Standby'}</span>
            </h2>
            <div className="call-queue" aria-label="Call queue">
              <div className="filters" aria-label="Incident line">
                {[0, 999, 995].map((n) => (
                  <button
                    key={n}
                    aria-pressed={line === n}
                    onClick={() => setLine(n)}
                  >
                    {n || 'All'}
                  </button>
                ))}
              </div>
              <div className="queue">
                {world.incidents.map(
                  (item, i) =>
                    (!line || item.channel === line) && (
                      <button
                        key={item.id}
                        aria-pressed={item === current}
                        onClick={() => select(item.id)}
                      >
                        {item.knowledge.location ? (
                          <span
                            className="queue-waypoint"
                            title="Confirmed location"
                          >
                            <Icon name="waypoint" />
                          </span>
                        ) : (
                          <img src="/art/incident-unknown.webp" alt="" />
                        )}
                        <span>
                          <b>Call {String(i + 1).padStart(3, '0')}</b>
                          <small title={item.knowledge.location?.label}>
                            {item.knowledge.location?.label ??
                              'Location unconfirmed'}
                          </small>
                        </span>
                        <i>{item.channel}</i>
                      </button>
                    ),
                )}
                {line !== 0 &&
                  !world.incidents.some((c) => c.channel === line) && (
                    <small className="empty-line">No calls on this line.</small>
                  )}
              </div>
            </div>
            {current ? (
              <article
                className={inConversation ? 'in-conversation' : undefined}
              >
                <button
                  className="primary"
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
                    ? 'Hold call'
                    : current.call === 'held'
                      ? 'Resume call'
                      : current.call === 'ended' || !activeIncident
                        ? 'Call closed'
                        : 'Answer call'}
                </button>
                <div className="call-sheet">
                  <h3>
                    {current.channel} ·{' '}
                    {current.knowledge.location?.label ??
                      'Location unconfirmed'}
                  </h3>
                  {!current.knowledge.opening && current.call === 'queued' && (
                    <p className="channel-idle">
                      Incoming call. Answer to speak to the caller.
                    </p>
                  )}
                  {!inConversation && notes}
                </div>
              </article>
            ) : (
              <p className="channel-idle">Waiting for an incoming call.</p>
            )}
            {voiceCase && (
              <VoiceChannel
                handset={handset}
                notes={notes}
                key={shiftKey}
                call={current}
                units={world.units}
                shift={shift}
                refresh={() => {
                  setWorld(shift.snapshot());
                  frameLocation(true);
                }}
                startClock={() => setRate((r) => r || 1)}
              />
            )}
          </section>
        </aside>
      </div>
      <footer>
        <div className="tools">
          <button
            disabled={
              busy ||
              !running ||
              !activeIncident ||
              !knownLocation ||
              unit.status !== 'available'
            }
            onClick={() => dispatch(unit.id)}
          >
            <Icon name="dispatch" />
            Dispatch unit
          </button>
          <button disabled={busy} onClick={checkMic}>
            <Icon name="mic" />
            Check mic
          </button>
          <button disabled={busy} onClick={() => persist('save')}>
            <Icon name="report" />
            Save shift
          </button>
          <button disabled={busy} onClick={() => persist('load')}>
            <Icon name="layers" />
            Load shift
          </button>
          {running ? (
            <button
              className="shift-action"
              disabled={busy}
              onClick={() => send({ type: 'finish' })}
            >
              End shift
            </button>
          ) : (
            <button
              className="shift-action"
              disabled={busy}
              onClick={() => replace(createShift())}
            >
              Start new shift
            </button>
          )}
        </div>
        <div className="fleet-overview" aria-label="Available units">
          {['police', 'fire', 'ambulance'].map((group) => {
            const team = world.units.filter(
              (row) => department(row.type) === group,
            );
            const available = team.filter(
              (row) => row.status === 'available',
            ).length;
            return (
              <span
                key={group}
                className={group}
                title={`${group}: ${available} of ${team.length} available`}
              >
                <Icon name={group === 'ambulance' ? 'medical' : group} />
                <span>{group}</span>
                <strong>
                  {available}/{team.length}
                </strong>
              </span>
            );
          })}
        </div>
        <span role="status">{message}</span>
      </footer>
      {!running && (
        <section className="debrief panel">
          <h2>Shift debrief</h2>
          <p>
            {score.resolved} resolved · {score.failed} failed · Score{' '}
            {Math.round(score.total)}/100
          </p>
          <ul>
            {score.incidentScores.map((row) => (
              <li key={row.incidentId}>
                {row.incidentId} · {Math.round(row.total)}/100
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
