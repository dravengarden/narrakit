import type { Beat, Bundle, Range, Unit } from "./schema.ts";

export interface Cue {
  readonly unitIndex: number;
  readonly unit: Unit;
  /** Present for non-prose units once the first beat has started. */
  readonly beat?: Beat;
  /** Current word: in the unit's text for prose, in the beat's sentence otherwise. */
  readonly word?: Range;
}

/** Index of the last item starting at or before `ms`, or -1. */
function lastStarted(items: readonly { readonly startMs: number }[], ms: number): number {
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((items[mid]?.startMs ?? Number.POSITIVE_INFINITY) <= ms) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

/** What to highlight at a media time. Between words the previous word stays lit. */
export function cueAt(bundle: Bundle, ms: number): Cue | undefined {
  const unitIndex = lastStarted(bundle.units, ms);
  const unit = bundle.units[unitIndex];
  if (!unit) return undefined;
  if (unit.kind === "prose") {
    const word = unit.words[lastStarted(unit.words, ms)];
    return { unitIndex, unit, ...(word && { word: word.show }) };
  }
  const beat = unit.beats[lastStarted(unit.beats, ms)];
  if (!beat) return { unitIndex, unit };
  const word = beat.words[lastStarted(beat.words, ms)];
  return { unitIndex, unit, beat, ...(word && { word: word.show }) };
}

function covers(target: string, wanted: string): boolean {
  if (target === wanted) return true;
  const range = /^line:(\d+)(?:-(\d+))?$/.exec(target);
  const line = /^line:(\d+)$/.exec(wanted);
  if (range && line) {
    const n = Number(line[1]);
    return Number(range[1]) <= n && n <= Number(range[2] ?? range[1]);
  }
  const cell = /^cell:(\d+),(\d+)$/.exec(wanted);
  return cell !== null && (target === `row:${cell[1]}` || target === `col:${cell[2]}`);
}

/** Media time for a tapped place: character offset in a block, or a target inside it. */
export function seekTo(bundle: Bundle, block: string, place?: number | string): number | undefined {
  const units = bundle.units.filter((u) => u.block === block);
  if (typeof place === "number") {
    const hit = units.findLast((u) => u.kind === "prose" && u.offset <= place);
    if (hit) return hit.startMs;
  } else if (place !== undefined) {
    for (const u of units) {
      if (u.kind === "prose") continue;
      const beat = u.beats.find((b) => b.targets.some((t) => covers(t, place)));
      if (beat) return beat.startMs;
    }
  }
  return units[0]?.startMs;
}

/** The matching media time in another voice, or undefined when the words differ. */
export function switchVoice(from: Bundle, to: Bundle, ms: number): number | undefined {
  if (from.script !== to.script) return undefined;
  const pieces = (b: Bundle) =>
    b.units.flatMap((u): readonly { readonly startMs: number; readonly endMs: number }[] =>
      u.kind === "prose" ? [u] : u.beats,
    );
  const old = pieces(from);
  const next = pieces(to);
  const i = lastStarted(old, ms);
  const a = old[i];
  const b = next[i];
  if (!a || !b) return 0;
  if (ms >= a.endMs) return next[i + 1]?.startMs ?? b.endMs;
  const done = (ms - a.startMs) / Math.max(1, a.endMs - a.startMs);
  return Math.round(b.startMs + done * (b.endMs - b.startMs));
}
