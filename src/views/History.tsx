import { useMemo } from "react";
import { exercise } from "../state/library";
import { useStore } from "../state/store";
import { EQUIP_SHORT, type SlotLog } from "../state/types";

interface DayGroup {
  dayId: string;
  logs: SlotLog[];
  sets: number;
  volume: number;
  last: number;
}

interface WeekGroup {
  week: number;
  days: DayGroup[];
  sets: number;
  volume: number;
}

interface CycleGroup {
  cycle: number;
  weeks: WeekGroup[];
  sets: number;
  volume: number;
}

const stamp = (at: number) =>
  new Date(at).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });

export function HistoryView() {
  const { state } = useStore();

  const cycles = useMemo<CycleGroup[]>(() => {
    const byCycle = new Map<number, Map<number, Map<string, SlotLog[]>>>();
    for (const log of state.logs) {
      if (!log.sets.length) continue;
      const weeks = byCycle.get(log.cycle) ?? new Map();
      const days = weeks.get(log.week) ?? new Map();
      days.set(log.dayId, [...(days.get(log.dayId) ?? []), log]);
      weeks.set(log.week, days);
      byCycle.set(log.cycle, weeks);
    }

    return [...byCycle.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([cycle, weeks]) => {
        const weekGroups: WeekGroup[] = [...weeks.entries()]
          .sort((a, b) => b[0] - a[0])
          .map(([week, days]) => {
            const dayGroups: DayGroup[] = [...days.entries()].map(([dayId, logs]) => ({
              dayId,
              logs: [...logs].sort((a, b) => a.slotId.localeCompare(b.slotId)),
              sets: logs.reduce((n, l) => n + l.sets.length, 0),
              volume: logs.reduce((n, l) => n + l.sets.reduce((m, s) => m + s.weight * s.reps, 0), 0),
              last: logs.reduce((m, l) => Math.max(m, ...l.sets.map((s) => s.at)), 0),
            }));
            return {
              week,
              days: dayGroups,
              sets: dayGroups.reduce((n, d) => n + d.sets, 0),
              volume: dayGroups.reduce((n, d) => n + d.volume, 0),
            };
          });
        return {
          cycle,
          weeks: weekGroups,
          sets: weekGroups.reduce((n, w) => n + w.sets, 0),
          volume: weekGroups.reduce((n, w) => n + w.volume, 0),
        };
      });
  }, [state.logs]);

  const totals = useMemo(
    () => ({
      cycle: cycles.length,
      weeks: cycles.reduce((n, c) => n + c.weeks.length, 0),
      sessions: cycles.reduce((n, c) => n + c.weeks.reduce((m, w) => m + w.days.length, 0), 0),
      sets: cycles.reduce((n, c) => n + c.sets, 0),
      volume: cycles.reduce((n, c) => n + c.volume, 0),
    }),
    [cycles],
  );

  if (totals.sets === 0) {
    return (
      <main className="page">
        <section className="lede">
          <h1 className="day-title">Nothing logged yet</h1>
          <p className="day-sub">
            Progress is kept per cycle, week and day. Skip a day and your place is still here.
          </p>
        </section>
        <div className="empty">
          <div className="mark-line" />
          <h2>Your first set lands here</h2>
          <p>
            Log a set on Today. Each one is filed under the cycle, week and day you were on, not the
            calendar, so a missed session never resets the program.
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="page">
      <section className="lede" style={{ paddingBottom: 10 }}>
        <h1 className="day-title">
          {totals.sets} {totals.sets === 1 ? "set" : "sets"} logged
        </h1>
        <p className="day-sub">
          {totals.sessions} {totals.sessions === 1 ? "session" : "sessions"} across {totals.weeks}{" "}
          {totals.weeks === 1 ? "week" : "weeks"} ·{" "}
          {Math.round(totals.volume).toLocaleString()} lb moved
        </p>
      </section>

      {cycles.map((c) => (
        <section key={c.cycle}>
          <div className="hist-head">
            <span className="hist-date">Cycle {c.cycle}</span>
            <span className="hist-meta">
              {c.sets} sets · {Math.round(c.volume).toLocaleString()} lb
            </span>
          </div>

          {c.weeks.map((w) => (
            <div key={w.week} style={{ borderTop: "1px solid var(--rule-soft)" }}>
              <div className="hist-head" style={{ paddingTop: 10, paddingBottom: 2 }}>
                <span className="micro" style={{ color: "var(--ink-2)" }}>
                  Week {w.week}
                </span>
                <span className="hist-meta">
                  {w.days.length} {w.days.length === 1 ? "day" : "days"}
                </span>
              </div>

              {w.days.map((d) => {
                const day = state.days.find((x) => x.id === d.dayId);
                return (
                  <div key={d.dayId}>
                    <div className="hist-head" style={{ paddingTop: 8, paddingBottom: 0 }}>
                      <span className="hist-meta" style={{ color: "var(--muted)" }}>
                        Day {day?.n ?? "?"} · {day?.title ?? d.dayId}
                      </span>
                      <span className="hist-meta">
                        {d.sets} {d.sets === 1 ? "set" : "sets"} · {stamp(d.last)}
                      </span>
                    </div>
                    {d.logs.map((log) => {
                      const slot = day?.slots.find((s) => s.id === log.slotId);
                      const ex = slot ? exercise(slot.exerciseId) : null;
                      const best = log.sets.reduce(
                        (m, s) => (s.weight * s.reps > m.weight * m.reps ? s : m),
                        log.sets[0],
                      );
                      return (
                        <div className="hist-slot" key={log.id}>
                          <div className="n">
                            {ex?.name ?? "Lift"}
                            {log.rating != null && (
                              <span className="hist-rating">
                                {log.rating > 0 ? `+${log.rating}` : log.rating}
                              </span>
                            )}
                          </div>
                          <div className="s">
                            <span
                              className={`badge eq-${ex?.equip ?? "barbell"}`}
                              style={{ marginRight: 6 }}
                            >
                              {ex ? EQUIP_SHORT[ex.equip] : "--"}
                            </span>
                            {log.sets.length} x <b>{best.weight}</b> lb ·{" "}
                            {log.sets.map((s) => s.reps).join(", ")} reps
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          ))}
        </section>
      ))}

      <p className="footnote">
        Volume counts every logged set as weight x reps. Progress is keyed by cycle, week and day,
        and nothing here leaves the device.
      </p>
    </main>
  );
}
