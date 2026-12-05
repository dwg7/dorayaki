/**
 * E053: revisions in words (documents/director.md, Translation step 3). A small fixed vocabulary turned into changes of a director plan's
 * fields; the plan is then compiled and checked again as any plan is. Pure: no DOM, no files. Words in a person's language are mapped to
 * these by whoever asks (a language model comes last, director.md).
 *
 * - `lower`, `higher`: the camera's height. A travel: its clearance and its places' heights (or shares), times 3/4 or 4/3. A beat with
 *   its own `framing.height_m`, or an orbit or crane without a beat before it to continue: that height. Else (the height comes from the
 *   fill and the pitch): the pitch 5 degrees flatter (lower) or steeper (higher), the same fill.
 * - `slower`, `faster`: `timing.pace` times 3/4 or 4/3.
 * - `closer`, `farther`: `framing.fill` times 1.3 or 1/1.3.
 * - `other-side`: `framing.from`, the opposite bearing.
 *
 * A beat that continues the one before it on the same subject takes its camera from there: height (without its own), side and, without
 * a fill of its own, distance are changed where that run of beats starts.
 */
import { DEFAULT_CLEARANCE_M, DEFAULT_PITCH_DEG, type BeatReport, type DirectorPlan, type PlanBeat } from "./director-plan.js";

export const REVISION_WORDS = ["lower", "higher", "slower", "faster", "closer", "farther", "other-side"] as const;
export type RevisionWord = (typeof REVISION_WORDS)[number];
/** One request: a word for a beat (1 is the first) or for every beat it applies to. */
export interface Revision { beat: number | "all"; word: RevisionWord }
export interface Change { beat: number; field: string; from: unknown; to: unknown }
export interface RevisionResult { plan: DirectorPlan; changes: Change[]; refused: string[] }

const HEIGHT_STEP = 3 / 4, PACE_STEP = 3 / 4, FILL_STEP = 1.3, PITCH_STEP_DEG = 5, FLATTEST_PITCH_DEG = 83, STEEPEST_PITCH_DEG = 30;
const round2 = (x: number): number => Math.round(x * 100) / 100;

/** "3 lower; all slower" -> revisions. */
export function parseRevisions(text: string): Revision[] {
  return text.split(/[;,]/).map((s) => s.trim()).filter(Boolean).map((s) => {
    const [where, word, ...rest] = s.split(/\s+/);
    const beat = where === "all" ? "all" : Number(where);
    if (rest.length || (beat !== "all" && !(Number.isInteger(beat) && beat >= 1)) || !(REVISION_WORDS as readonly string[]).includes(word ?? ""))
      throw new Error(`"${s}": a revision is "<beat number or all> <${REVISION_WORDS.join("|")}>"`);
    return { beat, word: word as RevisionWord };
  });
}

/** A travel, a follow and an eye are no part of a run on one subject. */
const alone = (b: PlanBeat): boolean => b.motion.type === "travel" || b.motion.type === "follow" || b.motion.type === "eye";

/** The first beat (0-based) of the run on one subject that beat `i` continues. */
function runHead(beats: readonly PlanBeat[], i: number): number {
  while (i > 0 && !alone(beats[i]!) && !alone(beats[i - 1]!) && beats[i - 1]!.subject === beats[i]!.subject) i--;
  return i;
}

/** `reports`: the compiled plan's (a word is relative to what the camera does now). */
export function revisePlan(plan: DirectorPlan, revisions: readonly Revision[], reports: readonly BeatReport[]): RevisionResult {
  const out = structuredClone(plan);
  const changes: Change[] = [], refused: string[] = [];
  const reportOf = (i: number): BeatReport | undefined => reports.find((r) => r.beat === i);
  const set = (i: number, object: object, field: string, key: string, to: unknown): void => {
    const o = object as Record<string, unknown>;
    const from = o[key];
    if (JSON.stringify(from) === JSON.stringify(to)) return;
    o[key] = to;
    changes.push({ beat: i + 1, field, from: from ?? null, to });
  };
  for (const { beat, word } of revisions) {
    const wanted = beat === "all" ? out.beats.map((_, i) => i) : [beat - 1];
    const done = new Set<number>(); // targets already changed by this word (several beats of a run share one)
    for (const i of wanted) {
      const b = out.beats[i];
      if (!b) { refused.push(`${beat} ${word}: the plan has ${out.beats.length} beats`); continue; }
      const refuse = (why: string): void => { if (beat !== "all") refused.push(`${beat} ${word}: ${why}`); };
      const down = word === "lower";
      if (word === "slower" || word === "faster") {
        const timing = (b.timing ??= {});
        set(i, timing, "timing.pace", "pace", round2((timing.pace ?? 1) * (word === "slower" ? PACE_STEP : 1 / PACE_STEP)));
        continue;
      }
      if (b.motion.type === "follow" && word !== "lower" && word !== "higher") { refuse("a follow flies its line; only its height and pace are revised"); continue; }
      if (b.motion.type === "eye") {
        // E059: only its height, where the framing gives it; a flight goes between the eyes either side, which are revised as theirs.
        if ((word !== "lower" && word !== "higher") || b.framing?.height_m === undefined) { refuse("an eye is revised in its pace, and in its height when the framing gives it"); continue; }
      }
      if (b.motion.type === "follow") {
        // E058: the heights given along the line go with the beat's.
        const k = word === "lower" ? HEIGHT_STEP : 1 / HEIGHT_STEP;
        b.motion.framing_at?.forEach((v, n) => { if (v.height_m !== undefined) set(i, v, `motion.framing_at[${n}].height_m`, "height_m", Math.round(v.height_m * k)); });
      }
      if (b.motion.type === "travel") {
        if (word !== "lower" && word !== "higher") { refuse("a travel has no framing; revise the beats at its ends"); continue; }
        const k = down ? HEIGHT_STEP : 1 / HEIGHT_STEP;
        set(i, b.motion, "motion.clearance_m", "clearance_m", Math.round((b.motion.clearance_m ?? out.defaults?.clearance_m ?? DEFAULT_CLEARANCE_M) * k));
        b.motion.via.forEach((v, n) => {
          if (v.height_m !== undefined) set(i, v, `motion.via[${n}].height_m`, "height_m", Math.round(v.height_m * k));
          if (v.height_share !== undefined) set(i, v, `motion.via[${n}].height_share`, "height_share", round2(v.height_share * k));
        });
        continue;
      }
      const head = runHead(out.beats, i);
      const own = b.framing ?? {};
      let t = i;
      if (word === "other-side") t = head;
      else if (word === "closer" || word === "farther") t = own.fill !== undefined ? i : head;
      else if (own.height_m === undefined) t = head;
      if (done.has(t)) continue;
      done.add(t);
      const target = out.beats[t]!;
      if (target.motion.type === "travel") { refuse("the beat has nothing of its own to change"); continue; }
      const framing = (target.framing ??= {});
      const report = reportOf(t);
      if (word === "closer" || word === "farther") {
        if (framing.fill === undefined) { refuse(`beat ${t + 1} has no fill`); continue; }
        set(t, framing, "framing.fill", "fill", round2(framing.fill * (word === "closer" ? FILL_STEP : 1 / FILL_STEP)));
      } else if (word === "other-side") {
        if (!report) { refuse(`beat ${t + 1} did not compile`); continue; }
        const start = report.bearing - (report.sweep_deg ?? 0);
        set(t, framing, "framing.from", "from", { bearing_deg: ((Math.round(start + 180) % 360) + 360) % 360 });
      } else if (framing.height_m !== undefined || target.motion.type === "crane") {
        const h = framing.height_m ?? report?.height_m;
        if (h === undefined) { refuse(`beat ${t + 1} did not compile`); continue; }
        set(t, framing, "framing.height_m", "height_m", Math.round(h * (down ? HEIGHT_STEP : 1 / HEIGHT_STEP)));
      } else {
        const pitch = framing.pitch_deg ?? out.defaults?.pitch_deg ?? DEFAULT_PITCH_DEG;
        const to = Math.min(FLATTEST_PITCH_DEG, Math.max(STEEPEST_PITCH_DEG, pitch + (down ? PITCH_STEP_DEG : -PITCH_STEP_DEG)));
        if (to === pitch) { refuse(`the pitch is already at its limit (${pitch} degrees)`); continue; }
        set(t, framing, "framing.pitch_deg", "pitch_deg", to);
      }
    }
  }
  return { plan: out, changes, refused };
}
