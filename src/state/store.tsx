import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { loadState, readSnapshot, saveSnapshot, saveState, wipeState } from "../lib/db";
import { exercise, startingWeight, targetsForRole } from "./library";
import { seedState } from "./seed";
import type { AppState, Formula, Slot, SlotLog } from "./types";

interface SetInput {
  dayId: string;
  slotId: string;
  week: number;
  cycle: number;
  weight: number;
  reps: number;
}

interface Store {
  state: AppState;
  ready: boolean;
  currentDay: AppState["days"][number];
  logFor: (dayId: string, slotId: string, week?: number, cycle?: number) => SlotLog | undefined;
  logSet: (input: SetInput) => void;
  undoSet: (dayId: string, slotId: string, week?: number, cycle?: number) => void;
  clearSlot: (dayId: string, slotId: string, week?: number, cycle?: number) => void;
  setSoreness: (dayId: string, slotId: string, value: number) => void;
  setRung: (rung: number) => void;
  setDay: (dayId: string) => void;
  nextDay: () => void;
  startCycle: () => void;
  patchSlot: (dayId: string, slotId: string, patch: Partial<Slot>) => void;
  swapExercise: (dayId: string, slotId: string, exerciseId: string, rm10: number) => void;
  setFormula: (patch: Partial<Formula>) => void;
  setPref: (patch: Partial<Pick<AppState, "restSec" | "sound" | "ticks" | "haptics" | "totalRungs">>) => void;
  resetAll: () => void;
  /** True when the session was rebuilt from the daily snapshot. */
  recovered: boolean;
  recoverSnapshot: () => void;
  importState: (raw: string) => { ok: boolean; error?: string };
  exportState: () => string;
}

const StoreCtx = createContext<Store | null>(null);

function hydrate(raw: unknown): AppState {
  const seed = seedState();
  if (!raw || typeof raw !== "object") return seed;
  const s = raw as Partial<AppState>;
  if (!Array.isArray(s.days) || s.days.length !== 6) return seed;
  // Older local state used the flat +lb ladder and hand-seeded rung 1 weights.
  // Move it once onto the sheet's own rule: 85% of 10RM, then x1.1 per rung.
  const stored = s.formula as { mode?: string } | undefined;
  const storedSchema = (s as { schema?: number }).schema ?? 1;
  const legacy = !stored?.mode || stored.mode === "compound";
  const formula = { ...seed.formula, ...(s.formula ?? {}) } as typeof seed.formula;
  const sound: AppState["sound"] =
    s.sound === "beep" || s.sound === "chime" || s.sound === "off"
      ? s.sound
      : s.sound
        ? "chime"
        : "off";
  if (legacy) {
    formula.mode = "percent";
    formula.pct = 0.02;
  }
  // Schema 1 stopped every lift at 3-5 sets. Lift the ceilings once.
  if (storedSchema < 2) {
    formula.setsCap = Math.max(6, formula.setsCap);
  }
  if (
    storedSchema < 3 ||
    !Array.isArray(formula.goals) ||
    formula.goals.length !== seed.formula.goals.length
  ) {
    formula.goals = seed.formula.goals;
  }
  return {
    ...seed,
    ...s,
    schema: seed.schema,
    sound,
    ticks: s.ticks ?? true,
    formula,
    days: s.days.map((d) => ({
      ...d,
      slots: d.slots.map((slot) => ({
        ...slot,
        targets: slot.targets ?? targetsForRole(slot.role),
        baseWeight: legacy ? startingWeight(slot.rm10, seed.formula.roundTo) : slot.baseWeight,
        // schema 1 capped most lifts at 3 sets; let the ladder run to rung 6
        capSets:
          storedSchema < 2 ? Math.max(slot.capSets ?? 6, 6) : (slot.capSets ?? 6),
      })),
    })),
    cycle: s.cycle ?? 1,
    logs: migrateLogs(Array.isArray(s.logs) ? (s.logs as unknown as Array<Record<string, unknown>>) : []),
  };
}

/**
 * Logs used to be keyed by calendar date. Move them onto cycle/week keys, which
 * is why a missed day no longer resets anything. Duplicates for the same key
 * collapse to the most recently touched one.
 */
function migrateLogs(raw: Array<Record<string, unknown>>): SlotLog[] {
  const byKey = new Map<string, SlotLog>();
  for (const entry of raw) {
    const cycle = typeof entry.cycle === "number" ? entry.cycle : 1;
    const week = typeof entry.week === "number" ? entry.week : typeof entry.rung === "number" ? entry.rung : 1;
    const dayId = String(entry.dayId ?? "");
    const slotId = String(entry.slotId ?? "");
    const sets = Array.isArray(entry.sets) ? (entry.sets as SlotLog["sets"]) : [];
    const ratingRaw = entry.rating;
    const rating =
      typeof ratingRaw === "number" && ![-2, -1, 0, 1, 2].includes(ratingRaw) && ratingRaw >= 0 && ratingRaw <= 4
        ? 2 - ratingRaw
        : (ratingRaw as number | undefined);
    const log: SlotLog = {
      id: `${cycle}:${week}:${dayId}:${slotId}`,
      cycle,
      week,
      dayId,
      slotId,
      sets,
      rating,
    };
    const existing = byKey.get(log.id);
    const touched = (l: SlotLog) => l.sets.reduce((m, s) => Math.max(m, s.at), 0);
    if (!existing || touched(log) >= touched(existing)) byKey.set(log.id, log);
  }
  return [...byKey.values()];
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(() => seedState());
  const [ready, setReady] = useState(false);
  const [canPersist, setCanPersist] = useState(false);
  const [recovered, setRecovered] = useState(false);
  const savedAt = useRef(0);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    let alive = true;
    loadState<AppState>()
      .then((res) => {
        if (!alive) return;
        if (res.value) {
          setState(hydrate(res.value));
          setCanPersist(true);
        } else {
          // Nothing readable. If a snapshot has a session in it, take it back
          // rather than silently starting from zero.
          const snap = readSnapshot<AppState>();
          const usable = snap?.state && Array.isArray(snap.state.logs) && snap.state.logs.length > 0;
          if (res.ok && usable) {
            setState(hydrate(snap.state));
            setRecovered(true);
          } else {
            setState(hydrate(null));
          }
          // If the store could not be read at all, do not write the seed over it.
          setCanPersist(res.ok);
        }
        setReady(true);
      })
      .catch(() => setReady(true));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!ready || !canPersist) return;
    const t = window.setTimeout(() => {
      savedAt.current = Date.now();
      void saveState(state);
    }, 180);
    return () => window.clearTimeout(t);
  }, [state, ready, canPersist]);

  // iOS can kill a suspended web app; write through the moment it goes away.
  useEffect(() => {
    const flush = () => {
      if (!canPersist) return;
      void saveState(stateRef.current);
      saveSnapshot(stateRef.current, true);
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", flush);
    };
  }, [canPersist]);

  const logFor = useCallback(
    (dayId: string, slotId: string, week = state.rung, cycle = state.cycle) =>
      state.logs.find(
        (l) => l.cycle === cycle && l.week === week && l.dayId === dayId && l.slotId === slotId,
      ),
    [state.logs, state.rung, state.cycle],
  );

  const upsert = useCallback(
    (dayId: string, slotId: string, week: number, cycle: number, fn: (log: SlotLog) => SlotLog) => {
      setState((prev) => {
        const id = `${cycle}:${week}:${dayId}:${slotId}`;
        const idx = prev.logs.findIndex((l) => l.id === id);
        if (idx === -1) {
          const log: SlotLog = { id, cycle, week, dayId, slotId, sets: [] };
          return { ...prev, logs: [...prev.logs, fn(log)] };
        }
        const logs = [...prev.logs];
        logs[idx] = fn(logs[idx]);
        return { ...prev, logs };
      });
    },
    [],
  );

  const value = useMemo<Store>(() => {
    const currentDay = state.days.find((d) => d.id === state.dayId) ?? state.days[0];
    return {
      state,
      ready,
      currentDay,
      logFor,
      logSet: ({ dayId, slotId, week, cycle, weight, reps }) => {
        upsert(dayId, slotId, week, cycle, (log) => ({
          ...log,
          rating: log.rating ?? 1,
          sets: [...log.sets, { weight, reps, at: Date.now() }],
        }));
      },
      undoSet: (dayId, slotId, week = state.rung, cycle = state.cycle) => {
        upsert(dayId, slotId, week, cycle, (log) => ({ ...log, sets: log.sets.slice(0, -1) }));
      },
      clearSlot: (dayId, slotId, week = state.rung, cycle = state.cycle) => {
        setState((prev) => ({
          ...prev,
          logs: prev.logs.filter(
            (l) =>
              !(l.cycle === cycle && l.week === week && l.dayId === dayId && l.slotId === slotId),
          ),
        }));
      },
      setSoreness: (dayId, slotId, value) => {
        upsert(dayId, slotId, state.rung, state.cycle, (log) => ({ ...log, rating: value }));
      },
      setRung: (rung) =>
        setState((p) => ({ ...p, rung: Math.min(Math.max(1, rung), p.totalRungs) })),
      setDay: (dayId) => setState((p) => ({ ...p, dayId })),
      nextDay: () =>
        setState((p) => {
          const idx = p.days.findIndex((d) => d.id === p.dayId);
          if (idx < p.days.length - 1) return { ...p, dayId: p.days[idx + 1].id };
          // Roll into the next week; the last week rolls into a new cycle.
          if (p.rung < p.totalRungs) return { ...p, rung: p.rung + 1, dayId: p.days[0].id };
          return {
            ...p,
            cycle: p.cycle + 1,
            rung: 1,
            dayId: p.days[0].id,
          };
        }),
      startCycle: () =>
        setState((p) => ({
          ...p,
          cycle: p.cycle + 1,
          rung: 1,
          dayId: p.days[0].id,
        })),
      patchSlot: (dayId, slotId, patch) =>
        setState((p) => ({
          ...p,
          days: p.days.map((d) =>
            d.id !== dayId
              ? d
              : { ...d, slots: d.slots.map((s) => (s.id === slotId ? { ...s, ...patch } : s)) },
          ),
        })),
      swapExercise: (dayId, slotId, exerciseId, rm10) =>
        setState((p) => ({
          ...p,
          days: p.days.map((d) =>
            d.id !== dayId
              ? d
              : {
                  ...d,
                  slots: d.slots.map((s) =>
                    s.id === slotId
                      ? {
                          ...s,
                          exerciseId,
                          rm10,
                          // A new pick starts fresh from 85% of its 10RM.
                          baseWeight: rm10 > 0 ? Math.round((rm10 * 0.85) / 5) * 5 : s.baseWeight,
                          incLb: exercise(exerciseId).equip === "barbell" ? 5 : s.incLb,
                        }
                      : s,
                  ),
                },
          ),
        })),
      setFormula: (patch) => setState((p) => ({ ...p, formula: { ...p.formula, ...patch } })),
      setPref: (patch) => setState((p) => ({ ...p, ...patch })),
      resetAll: () => {
        void wipeState();
        setRecovered(false);
        setState(seedState());
      },
      recovered,
      recoverSnapshot: () => {
        const snap = readSnapshot<AppState>();
        if (!snap?.state) return;
        setState(hydrate(snap.state));
        setCanPersist(true);
        setRecovered(true);
      },
      importState: (raw) => {
        try {
          const parsed = JSON.parse(raw) as Partial<AppState>;
          if (!Array.isArray(parsed.days) || parsed.days.length !== 6) {
            return { ok: false, error: "Not a Fitz backup file." };
          }
          setState(hydrate(parsed));
          return { ok: true };
        } catch {
          return { ok: false, error: "Could not read that file." };
        }
      },
      exportState: () => JSON.stringify(state, null, 2),
    };
  }, [state, ready, logFor, upsert]);

  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>;
}

export function useStore(): Store {
  const ctx = useContext(StoreCtx);
  if (!ctx) throw new Error("useStore outside provider");
  return ctx;
}
