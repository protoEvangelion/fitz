export type Equip = "ft" | "barbell" | "free" | "machine" | "body";

export type Muscle =
  | "chest"
  | "back"
  | "shoulders"
  | "biceps"
  | "triceps"
  | "quads"
  | "hamstrings"
  | "glutes"
  | "calves"
  | "abs"
  | "traps";

export type Pattern =
  | "push"
  | "pull"
  | "squat"
  | "hinge"
  | "arms"
  | "delts"
  | "core"
  | "calves"
  | "traps";

export interface Exercise {
  id: string;
  name: string;
  equip: Equip;
  pattern: Pattern;
  /** Primary body part. The swap list is scoped to the slot's targets. */
  muscle: Muscle;
  hint?: string;
}

export interface Slot {
  id: string;
  role: string;
  /** Body parts this slot is for. Empty = no scoping. */
  targets: Muscle[];
  exerciseId: string;
  /** Estimated 10-rep max. Used to suggest a starting weight. */
  rm10: number;
  /** Weight used on rung 1. This is the seed value from the sheet. */
  baseWeight: number;
  /** Sets on rung 1. */
  baseSets: number;
  /** Hard ceiling for sets as rungs climb. */
  capSets: number;
  /** Step in lb per rung. null = use the global default. */
  incLb: number | null;
  /** Rep target per set. The sheet asks for 15. */
  repGoal: number;
}

export interface Day {
  id: string;
  n: number;
  title: string;
  focus: string;
  bridge?: string;
  slots: Slot[];
}

export interface SetRec {
  weight: number;
  reps: number;
  at: number;
}

/**
 * Progress is keyed by where you are in the program, not by the calendar:
 * cycle, week, day, lift. Miss a day or a week and nothing moves.
 */
export interface SlotLog {
  id: string;
  cycle: number;
  week: number;
  dayId: string;
  slotId: string;
  sets: SetRec[];
  rating?: number;
}

/** Rep goal for one rung: reps left in the tank, and whether the last set goes to failure. */
export interface Goal {
  rir: number;
  fail: boolean;
}

export interface Formula {
  /**
   * percent: weight(rung) = MROUND(base x (1 + pct x (rung - 1)), roundTo)
   *          base is 85% of the 10RM, so rung 6 sits at +10% of the base.
   * step:    weight(rung) = MROUND(base + stepLb x (rung - 1), roundTo)
   */
  mode: "percent" | "step";
  pct: number;
  stepLb: number;
  roundTo: number;
  setsCap: number;
  /** One goal per rung, in order. Rung 6 on the sheet is 1 RIR, no failure set. */
  goals: Goal[];
}

export interface AppState {
  version: 1;
  /** One full pass through the six weeks. Starting a new cycle bumps this. */
  cycle: number;
  /** Shape of the persisted state. Bumped when a stored value needs rewriting. */
  schema: number;
  rung: number;
  totalRungs: number;
  dayId: string;
  restSec: number;
  /** End-of-rest cue: off, a short double beep, or the three-note chime. */
  sound: "off" | "beep" | "chime";
  /** 3-2-1 ticks before the end cue. */
  ticks: boolean;
  haptics: boolean;
  formula: Formula;
  days: Day[];
  logs: SlotLog[];
  createdAt: number;
}

/**
 * Recovery check-in. Written the way the sheet writes it: the higher the number,
 * the more recovered you were, so 2 means "add work" and -2 means "back off".
 */
export const SORENESS = [
  {
    value: 2,
    label: "2",
    short: "No pump",
    brief: "Wasn't sore, and got almost no pump.",
    long: "Wasn't sore at all in the muscles I trained today, and got almost no pump whatsoever.",
  },
  {
    value: 1,
    label: "1",
    short: "Pumped",
    brief: "Wasn't sore, but felt a pump.",
    long: "Wasn't sore at all in the muscles I trained today, but I could definitely feel a pump.",
  },
  {
    value: 0,
    label: "0",
    short: "Right",
    brief: "Barely sore, good pump, plenty of work.",
    long: "Either just barely healed or a tiny bit sore, got a good pump, and this was plenty of work.",
  },
  {
    value: -1,
    label: "-1",
    short: "Sore",
    brief: "Still notably sore, a lot of work.",
    long: "Still notably sore from last time, and it felt like a lot of work to complete the sets.",
  },
  {
    value: -2,
    label: "-2",
    short: "Very sore",
    brief: "Still very sore, felt like overkill.",
    long: "Still very sore from last time, and it felt like overkill to complete the sets today.",
  },
] as const;

/** Sets added or removed for a check-in value. 1 is the default and changes nothing. */
export const SORENESS_SET_DELTA: Record<number, number> = { 2: 1, 1: 0, 0: 0, "-1": -1, "-2": -2 };

export function sorenessEntry(value: number) {
  return SORENESS.find((s) => s.value === value) ?? SORENESS[1];
}

export const EQUIP_LABEL: Record<Equip, string> = {
  ft: "Functional trainer",
  barbell: "Barbell",
  free: "Free weights",
  machine: "Machine",
  body: "Bodyweight",
};

export const EQUIP_SHORT: Record<Equip, string> = {
  ft: "FT",
  barbell: "BB",
  free: "DB",
  machine: "MC",
  body: "BW",
};
