/** Block list version understood by the author and player. */
export const BLOCK_CONTRACT = 4;

/** Half-open range in UTF-16 code units of a unit's canonical text. */
export type Range = readonly [start: number, end: number];

export type UnitKind = "prose" | "code" | "table" | "diagram" | "component" | "math" | "image";

/** A run of canonical text and how it is spoken. Segments cover the text in order, without gaps. */
export interface Segment {
  readonly show: Range;
  readonly say: string;
  /** What decided the reading: "text", "lexicon", "rule:<name>", "model", or "human". */
  readonly by: string;
}

/** A spoken word. `show` indexes the unit's text, or the beat's `say` inside a beat. */
export interface Word {
  readonly startMs: number;
  readonly endMs: number;
  readonly show: Range;
}

/** One short sentence about part of a non-prose block. */
export interface Beat {
  readonly targets: readonly string[];
  readonly say: string;
  readonly startMs: number;
  readonly endMs: number;
  /** Empty when alignment was not trustworthy; the whole beat is then shown. */
  readonly words: readonly Word[];
}

interface UnitBase {
  /** Stable block id supplied by the host adapter. */
  readonly block: string;
  /** Digest of the block's canonical text or source, checked before highlighting. */
  readonly blockHash: string;
  readonly startMs: number;
  readonly endMs: number;
}

export interface ProseUnit extends UnitBase {
  readonly kind: "prose";
  /** Where this sentence starts in the block's canonical text. */
  readonly offset: number;
  readonly text: string;
  readonly segments: readonly Segment[];
  /** Empty when alignment was not trustworthy; the whole sentence is then shown. */
  readonly words: readonly Word[];
}

export interface BlockUnit extends UnitBase {
  readonly kind: Exclude<UnitKind, "prose">;
  readonly beats: readonly Beat[];
}

export type Unit = ProseUnit | BlockUnit;

export interface Bundle {
  readonly schema: 1;
  readonly contract?: number;
  /** Changes whenever anything a player binds to changes. */
  readonly revision: string;
  /** Revision of the document the narration was made from. */
  readonly document: string;
  /** Bundles with the same script are the same words and beats in different voices. */
  readonly script: string;
  readonly voice: string;
  readonly lang: string;
  readonly audio: { readonly digest: string; readonly durationMs: number };
  readonly units: readonly Unit[];
}

const TARGET =
  /^(block|line:[1-9]\d*(-[1-9]\d*)?|row:[1-9]\d*|col:[1-9]\d*|cell:[1-9]\d*,[1-9]\d*|node:[^\s>#]+|edge:[^\s>#]+>[^\s>#]+(#[1-9]\d*)?)$/;

export function isTarget(value: string): boolean {
  if (!TARGET.test(value) || (value.startsWith("edge:") && value.endsWith("#1"))) return false;
  const lines = /^line:(\d+)-(\d+)$/.exec(value);
  return !lines || Number(lines[1]) <= Number(lines[2]);
}

/** Returns every structural problem; an empty list means the bundle is safe to play. */
export function checkBundle(bundle: Bundle): string[] {
  const problems: string[] = [];
  const span = (at: string, s: number, e: number, lo: number, hi: number) => {
    if (!(Number.isInteger(s) && Number.isInteger(e) && lo <= s && s <= e && e <= hi))
      problems.push(`${at}: invalid time ${s}-${e} within ${lo}-${hi}`);
  };
  const words = (at: string, list: readonly Word[], length: number, lo: number, hi: number) => {
    let previous = lo;
    for (const [i, w] of list.entries()) {
      span(`${at}.words[${i}]`, w.startMs, w.endMs, previous, hi);
      previous = w.startMs;
      if (!(0 <= w.show[0] && w.show[0] < w.show[1] && w.show[1] <= length))
        problems.push(`${at}.words[${i}]: range outside text`);
    }
  };
  if (bundle.schema !== 1) problems.push(`unsupported schema ${String(bundle.schema)}`);
  let previous = 0;
  for (const [i, unit] of bundle.units.entries()) {
    const at = `units[${i}]`;
    span(at, unit.startMs, unit.endMs, previous, bundle.audio.durationMs);
    previous = unit.endMs;
    if (unit.kind === "prose") {
      let end = 0;
      for (const s of unit.segments) {
        if (s.show[0] !== end || s.show[1] <= s.show[0])
          problems.push(`${at}: segments must cover the text in order`);
        end = s.show[1];
      }
      if (end !== unit.text.length) problems.push(`${at}: segments do not cover the text`);
      words(at, unit.words, unit.text.length, unit.startMs, unit.endMs);
    } else {
      let from = unit.startMs;
      for (const [j, beat] of unit.beats.entries()) {
        const where = `${at}.beats[${j}]`;
        span(where, beat.startMs, beat.endMs, from, unit.endMs);
        from = beat.endMs;
        if (beat.targets.length === 0) problems.push(`${where}: no target`);
        for (const t of beat.targets)
          if (!(unit.kind === "component" ? componentKey(t) : isTarget(t)))
            problems.push(`${where}: invalid target ${t}`);
        words(where, beat.words, beat.say.length, beat.startMs, beat.endMs);
      }
    }
  }
  return problems;
}

// Component keys are opaque and must also be checked against the source at authoring time.
export function componentKey(key: string): boolean {
  return (
    typeof key === "string" && key.trim() !== "" && !(/^edge:/.test(key) && key.endsWith("#1"))
  );
}
