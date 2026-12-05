import React from 'react';
import { Award, RotateCcw } from 'lucide-react';
import { SCENARIOS } from '../../shared/scenarios';
import type { GameState } from '../../shared/types';

interface ShiftDebriefModalProps {
  game: GameState;
  onReset: () => void;
}

export const ShiftDebriefModal: React.FC<ShiftDebriefModalProps> = ({ game, onReset }) => {
  if (!game.shiftEnded) return null;

  const evaluations = SCENARIOS.map((s) => ({
    scenario: s,
    eval: game.incidents[s.id]?.evaluation,
  }));

  const scores = evaluations.map((e) => e.eval?.score ?? 0);
  const avg = Math.round(scores.reduce((a, b) => a + b, 0) / Math.max(1, scores.length));
  const overallGrade = avg >= 92 ? 'S' : avg >= 80 ? 'A' : avg >= 65 ? 'B' : avg >= 50 ? 'C' : 'D';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-400">
              <Award className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-white">Shift Debrief & Operator Rating</h2>
              <p className="text-sm text-slate-400">
                Deterministic simulation evaluation across all {SCENARIOS.length} emergency calls
              </p>
            </div>
          </div>
          <div className="text-right">
            <div className="text-3xl font-black text-cyan-400">{overallGrade}</div>
            <div className="text-xs font-medium text-slate-400">Avg {avg} / 100</div>
          </div>
        </div>

        <div className="mt-4 space-y-3">
          {evaluations.map(({ scenario, eval: ev }) => (
            <div
              key={scenario.id}
              className="rounded-xl border border-slate-800 bg-slate-950/70 p-4"
            >
              <div className="flex items-center justify-between">
                <div>
                  <span className="mr-2 rounded bg-slate-800 px-1.5 py-0.5 text-xs font-bold text-cyan-300">
                    {scenario.hotline}
                  </span>
                  <span className="font-semibold text-white">{scenario.title}</span>
                  <span className="ml-2 text-xs text-slate-400">{scenario.district}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-slate-200">{ev?.score ?? 0}/100</span>
                  <span className="rounded-md bg-cyan-500/20 px-2 py-0.5 text-sm font-black text-cyan-300">
                    {ev?.grade ?? 'D'}
                  </span>
                </div>
              </div>
              {ev?.feedback && (
                <ul className="mt-2 space-y-1 text-xs text-slate-300">
                  {ev.feedback.map((line, i) => (
                    <li key={i} className="flex items-start gap-1.5">
                      <span className="text-cyan-400">•</span>
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>

        <div className="mt-6 flex justify-end">
          <button
            onClick={onReset}
            className="inline-flex items-center gap-2 rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400"
          >
            <RotateCcw className="h-4 w-4" />
            Start New Shift
          </button>
        </div>
      </div>
    </div>
  );
};
