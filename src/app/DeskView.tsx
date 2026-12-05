import type { SessionScore, WorldSnapshot } from '../simulation/types';

export const deskTabs = [
  ['Dispatch', 'dispatch-desk'],
  ['Units', 'units'],
  ['Incidents', 'warning'],
  ['Intel', 'intel'],
  ['Reports', 'report'],
] as const;
export type DeskTab = (typeof deskTabs)[number][0];

interface Props {
  view: Exclude<DeskTab, 'Dispatch'>;
  world: WorldSnapshot;
  score: SessionScore;
  openUnit(id: string): void;
  openCall(id: string): void;
  close(): void;
}

export function DeskView({
  view,
  world,
  score,
  openUnit,
  openCall,
  close,
}: Props) {
  const calls = world.incidents;
  const open = calls.filter((call) => call.closedAtMs === undefined);
  const title = {
    Units: 'Unit directory',
    Incidents: 'Incident register',
    Intel: 'Operational intelligence',
    Reports: 'Shift report',
  }[view];
  return (
    <section className="panel desk-view" aria-label={title}>
      <h2>
        {title}
        <button aria-label="Return to dispatch" onClick={close}>
          ×
        </button>
      </h2>
      <div className="view-body">
        {view === 'Units' && (
          <table>
            <thead>
              <tr>
                <th>Call sign</th>
                <th>Type</th>
                <th>Status</th>
                <th>Base</th>
              </tr>
            </thead>
            <tbody>
              {world.units.map((u) => (
                <tr key={u.id}>
                  <td>
                    <button onClick={() => openUnit(u.id)}>{u.id}</button>
                  </td>
                  <td>{u.type.replaceAll('_', ' ')}</td>
                  <td>{u.status.replaceAll('_', ' ')}</td>
                  <td>{u.base}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {view === 'Incidents' && (
          <table>
            <thead>
              <tr>
                <th>Call</th>
                <th>Line</th>
                <th>Location</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {calls.map((c, i) => (
                <tr key={c.id}>
                  <td>
                    <button onClick={() => openCall(c.id)}>
                      Call {String(i + 1).padStart(3, '0')}
                    </button>
                  </td>
                  <td>{c.channel}</td>
                  <td>{c.knowledge.location?.label ?? 'Unconfirmed'}</td>
                  <td>{c.status.replaceAll('_', ' ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {view === 'Intel' && (
          <>
            <h3>Active call intelligence</h3>
            {open.length === 0 && <p>No active calls.</p>}
            {open.map((c) => (
              <div className="intel-item" key={c.id}>
                <strong>
                  {c.channel} ·{' '}
                  {c.knowledge.location?.label ?? 'Location unconfirmed'}
                </strong>
                <p>{c.knowledge.opening ?? 'Awaiting caller contact.'}</p>
                {c.knowledge.facts.map((f) => (
                  <p key={f.id}>{f.text}</p>
                ))}
              </div>
            ))}
          </>
        )}
        {view === 'Reports' && (
          <>
            <div className="metrics">
              {Object.entries({
                Resolved: score.resolved,
                Failed: score.failed,
                Pending: score.pending,
                Score: Math.round(score.total),
              }).map(([label, value]) => (
                <div key={label}>
                  <strong>{value}</strong>
                  <small>{label}</small>
                </div>
              ))}
            </div>
            <h3>Closed incidents</h3>
            {score.incidentScores.length === 0 ? (
              <p>No incidents closed yet.</p>
            ) : (
              score.incidentScores.map((row) => (
                <p key={row.incidentId}>
                  {row.incidentId} · {Math.round(row.total)}/100
                </p>
              ))
            )}
          </>
        )}
      </div>
    </section>
  );
}
