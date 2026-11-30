import { useRef, useState } from "react";
import { clock, targetSets, targetWeight, todayKey } from "../state/formula";
import { useStore } from "../state/store";
import { SORENESS, SORENESS_SET_DELTA } from "../state/types";
import * as sound from "../lib/audio";
import { readSnapshot } from "../lib/db";

function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      className={on ? "chip is-on" : "chip"}
      onClick={() => onChange(!on)}
      aria-pressed={on}
      aria-label={label}
    >
      {on ? "On" : "Off"}
    </button>
  );
}

export function SetupView() {
  const {
    state,
    currentDay,
    setFormula,
    setPref,
    resetAll,
    startCycle,
    exportState,
    importState,
    recovered,
    recoverSnapshot,
  } = useStore();
  const [msg, setMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const example = state.days[0].slots[2];
  const nextSets = targetSets(example, 2, state.formula);
  const nextWeight = targetWeight(example, 2, state.formula);
  const thirdWeight = targetWeight(example, 3, state.formula);
  const percent = state.formula.mode === "percent";

  const snapshot = readSnapshot<{ logs?: Array<{ sets?: unknown[] }> }>();
  const snapshotSets =
    snapshot?.state?.logs?.reduce((n, l) => n + (l.sets?.length ?? 0), 0) ?? 0;
  let lastExport = 0;
  try {
    lastExport = Number(localStorage.getItem("fitz:lastExport") ?? "0");
  } catch {
    lastExport = 0;
  }

  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;

  const flash = (text: string) => {
    setMsg(text);
    window.setTimeout(() => setMsg(null), 2600);
  };

  const download = () => {
    const blob = new Blob([exportState()], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `fitz-${todayKey()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    try {
      localStorage.setItem("fitz:lastExport", String(Date.now()));
    } catch {
      /* ignore */
    }
    flash("Backup saved to this phone.");
  };

  return (
    <main className="page">
      <section className="lede" style={{ paddingBottom: 14 }}>
        <h1 className="day-title">How the numbers move</h1>
        <p className="day-sub">
          Week 1 is 85% of your 10RM. Every week after adds a set and 2% of that base weight, so
          week 6 lands at 1.10x - changing one 10RM moves the whole ladder.
        </p>
      </section>

      <section className="block">
        <h2>The formula</h2>
        <p>Three lines, no hidden cells. A week is one pass through the same six days.</p>
        <div className="note">
          <code>base = MROUND(10RM x 0.85, 5)</code>
          {percent ? (
            <>
              <code>k = 1, 1.02, 1.04 ... 1.10 (by rung)</code>
              <code>weight = MROUND(base x k, 5)</code>
            </>
          ) : (
            <code>weight = base + {state.formula.stepLb} x (rung - 1)</code>
          )}
          <code>sets = base sets + (rung - 1)</code>
          <span style={{ display: "block", marginTop: 8, color: "var(--dim)", fontSize: 12 }}>
            rounded to {state.formula.roundTo} lb, capped by the lift
          </span>
        </div>

        <div className="field">
          <div className="row2">
            <label>Progression</label>
            <div className="segmented">
              <button
                className={percent && state.formula.pct === 0.02 ? "is-on" : ""}
                onClick={() => setFormula({ mode: "percent", pct: 0.02 })}
              >
                +2%
              </button>
              <button
                className={percent && state.formula.pct === 0.05 ? "is-on" : ""}
                onClick={() => setFormula({ mode: "percent", pct: 0.05 })}
              >
                +5%
              </button>
              <button className={!percent ? "is-on" : ""} onClick={() => setFormula({ mode: "step" })}>
                + lb
              </button>
            </div>
          </div>
        </div>

        {!percent && (
          <div className="field">
            <div className="row2">
              <label>Pounds per week</label>
              <div className="segmented">
                {[2.5, 5, 10].map((v) => (
                  <button
                    key={v}
                    className={state.formula.stepLb === v ? "is-on" : ""}
                    onClick={() => setFormula({ stepLb: v })}
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        <div className="field">
          <div className="row2">
            <label>Round weights to</label>
            <div className="segmented">
              {[1, 5, 10].map((v) => (
                <button
                  key={v}
                  className={state.formula.roundTo === v ? "is-on" : ""}
                  onClick={() => setFormula({ roundTo: v })}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="field">
          <div className="row2">
            <label>Set ceiling</label>
            <div className="segmented">
              {[4, 5, 6].map((v) => (
                <button
                  key={v}
                  className={state.formula.setsCap === v ? "is-on" : ""}
                  onClick={() => setFormula({ setsCap: v })}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="goals">
          <p className="micro" style={{ margin: "18px 0 2px" }}>
            Rep goal by week
          </p>
          {state.formula.goals.map((g, i) => (
            <div className="goalrow" key={i}>
              <span className="num" style={{ color: "var(--dim)", fontSize: 11 }}>
                W{i + 1}
              </span>
              <div className="segmented">
                <button
                  onClick={() =>
                    setFormula({
                      goals: state.formula.goals.map((x, j) =>
                        j === i ? { ...x, rir: Math.max(0, x.rir - 1) } : x,
                      ),
                    })
                  }
                  aria-label={`Fewer RIR on week ${i + 1}`}
                >
                  -
                </button>
                <span className="stepper-value num">{g.rir}</span>
                <button
                  onClick={() =>
                    setFormula({
                      goals: state.formula.goals.map((x, j) =>
                        j === i ? { ...x, rir: Math.min(10, x.rir + 1) } : x,
                      ),
                    })
                  }
                  aria-label={`More RIR on week ${i + 1}`}
                >
                  +
                </button>
              </div>
              <button
                className={g.fail ? "chip is-on" : "chip"}
                onClick={() =>
                  setFormula({
                    goals: state.formula.goals.map((x, j) => (j === i ? { ...x, fail: !x.fail } : x)),
                  })
                }
                aria-pressed={g.fail}
                aria-label={`Last set to failure on week ${i + 1}`}
              >
                {g.fail ? "to failure" : "no failure"}
              </button>
            </div>
          ))}
        </div>

        <p className="footnote" style={{ padding: "14px 0 0" }}>
          With your numbers: {example.rm10} 10RM gives {example.baseWeight} lb on week 1,{" "}
          {nextWeight} on week 2 ({nextSets} sets), {thirdWeight} on week 3. The set ceiling stops it
          climbing past {example.capSets}.
        </p>
      </section>

      <section className="block">
        <h2>Rest and cues</h2>
        <p>Starts when you log a set. The end cue is yours to pick.</p>

        <div className="field">
          <div className="row2">
            <label>Default rest</label>
            <div className="segmented">
              <button
                onClick={() => setPref({ restSec: Math.max(15, state.restSec - 15) })}
                aria-label="15 seconds less rest"
              >
                -
              </button>
              <span className="stepper-value num" style={{ minWidth: 58 }}>
                {clock(state.restSec)}
              </span>
              <button
                onClick={() => setPref({ restSec: Math.min(900, state.restSec + 15) })}
                aria-label="15 seconds more rest"
              >
                +
              </button>
            </div>
          </div>
        </div>
        <div className="presets">
          {[60, 120, 180, 240].map((v) => (
            <button
              key={v}
              className={state.restSec === v ? "chip is-on" : "chip"}
              onClick={() => setPref({ restSec: v })}
            >
              {clock(v)}
            </button>
          ))}
        </div>

        <div className="field">
          <div className="row2">
            <label>End of rest</label>
            <div className="segmented">
              {(["off", "beep", "chime"] as const).map((v) => (
                <button
                  key={v}
                  className={state.sound === v ? "is-on" : ""}
                  onClick={() => {
                    sound.unlock();
                    if (v === "beep") sound.restBeep();
                    if (v === "chime") sound.restDone();
                    setPref({ sound: v });
                  }}
                >
                  {v === "off" ? "Off" : v === "beep" ? "Beep" : "Chime"}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="field">
          <div className="row2">
            <label>3-2-1 ticks</label>
            <Toggle
              on={state.ticks}
              label="Countdown ticks"
              onChange={(v) => {
                sound.unlock();
                if (v) sound.restTick();
                setPref({ ticks: v });
              }}
            />
          </div>
        </div>

        <div className="field">
          <div className="row2">
            <label>Vibration</label>
            <Toggle on={state.haptics} label="Vibration" onChange={(v) => setPref({ haptics: v })} />
          </div>
        </div>
      </section>

      <section className="block">
        <h2>Cycle</h2>
        <p>
          A cycle is one pass through all six weeks. Progress is filed under cycle, week and day, so
          a missed day or a missed week keeps its place.
        </p>
        <div className="field">
          <div className="row2">
            <label>Now</label>
            <span className="num" style={{ fontSize: 14, color: "var(--ink)" }}>
              Cycle {state.cycle} · Week {state.rung} · Day {currentDay.n}
            </span>
          </div>
        </div>
        <button
          className="btn btn-block"
          style={{ marginTop: 12 }}
          onClick={() => {
            if (
              window.confirm(
                `Start cycle ${state.cycle + 1} from week 1, day 1? The board clears, the log keeps cycle ${state.cycle}.`,
              )
            ) {
              startCycle();
              flash(`Cycle ${state.cycle + 1} started.`);
            }
          }}
        >
          Start cycle {state.cycle + 1}
        </button>
      </section>

      <section className="block">
        <h2>The soreness check-in</h2>
        <p>
          One slider per lift, default 1. It trims or adds sets for this lift at the current week and
          day; the weight ladder never changes.
        </p>
        <div style={{ marginTop: 10 }}>
          {SORENESS.map((s) => {
            const delta = SORENESS_SET_DELTA[s.value] ?? 0;
            return (
              <div
                key={s.value}
                style={{
                  display: "grid",
                  gridTemplateColumns: "44px 1fr auto",
                  gap: 10,
                  padding: "9px 0",
                  borderTop: "1px solid var(--rule-soft)",
                  alignItems: "baseline",
                }}
              >
                <span className="num" style={{ color: "var(--lime)", fontSize: 13 }}>
                  {s.value}
                </span>
                <span style={{ color: "var(--muted)", fontSize: 12.5 }}>{s.long}</span>
                <span className="num" style={{ color: "var(--dim)", fontSize: 11.5 }}>
                  {delta === 0
                    ? "same"
                    : `${delta > 0 ? "+" : ""}${delta} ${Math.abs(delta) === 1 ? "set" : "sets"}`}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      <section className="block">
        <h2>On this device</h2>
        <p>
          {standalone
            ? "Running from the home screen. Everything works offline."
            : isIOS
              ? "Add it to the home screen: tap Share, then Add to Home Screen. It opens full screen and works with no signal."
              : "Install it from the browser menu: Install app or Add to Home screen."}
        </p>
        <p className="footnote" style={{ padding: "10px 0 0" }}>
          Storage is local: IndexedDB with a localStorage mirror. No account, no sync, no requests.
        </p>
      </section>

      <section className="block">
        <h2>Data</h2>
        <p>
          {lastExport
            ? `Last export ${new Date(lastExport).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}.`
            : "No export yet. The daily snapshot below only survives while this browser keeps its site data."}
        </p>

        {state.logs.length === 0 && snapshotSets > 0 && snapshot && (
          <div className="note">
            <p style={{ margin: "0 0 10px", color: "var(--ink-2)" }}>
              A snapshot from{" "}
              {new Date(snapshot.at).toLocaleDateString(undefined, { day: "numeric", month: "short" })} holds{" "}
              {snapshotSets} logged {snapshotSets === 1 ? "set" : "sets"}.
            </p>
            <button className="btn btn-block" onClick={recoverSnapshot}>
              Restore that session
            </button>
          </div>
        )}

        {recovered && (
          <p className="footnote" style={{ padding: "10px 0 0" }}>
            This session was rebuilt from the daily snapshot.
          </p>
        )}

        <div style={{ display: "grid", gap: 8, marginTop: 12 }}>
          <button className="btn btn-block" onClick={download}>
            Export backup (.json)
          </button>
          <button className="btn btn-block" onClick={() => fileRef.current?.click()}>
            Import backup
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            style={{ display: "none" }}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              const text = await file.text();
              const res = importState(text);
              flash(res.ok ? "Backup restored." : (res.error ?? "Could not import."));
              e.target.value = "";
            }}
          />
          <button
            className="btn btn-block btn-danger"
            onClick={() => {
              if (window.confirm("Reset every lift, week and logged set back to your week 1 numbers?")) {
                resetAll();
                flash("Back to week 1.");
              }
            }}
          >
            Reset to week 1 defaults
          </button>
        </div>
      </section>

      <p className="footnote" style={{ paddingBottom: 30 }}>
        Fitz · {state.logs.reduce((n, l) => n + l.sets.length, 0)}{" "}
        {state.logs.reduce((n, l) => n + l.sets.length, 0) === 1 ? "set" : "sets"} stored locally ·
        build {__BUILD__} UTC
      </p>

      {msg && (
        <div className="toast" role="status">
          {msg}
        </div>
      )}
    </main>
  );
}
