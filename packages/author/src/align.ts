import type { Range, Segment, Word } from "@narrakit/core";

/** A token from a forced aligner, in the order it was spoken. */
export interface AlignedToken {
  readonly text: string;
  readonly startMs: number;
  readonly endMs: number;
}

const SPOKEN = /[\p{L}\p{N}]/u;

/**
 * Maps aligner tokens back to the shown text, one result per sentence. A sentence whose tokens do
 * not match, run backwards, or are mostly instantaneous gets `null`: callers then highlight the
 * whole sentence instead of guessing.
 */
export function projectWords(
  tokens: readonly AlignedToken[],
  sentences: readonly (readonly Segment[])[],
): (Word[] | null)[] {
  // One entry per spoken character: who owns it and which shown range it lights.
  const chars: { char: string; sentence: number; show: Range }[] = [];
  for (const [sentence, segments] of sentences.entries())
    for (const segment of segments) {
      const same = segment.by === "text";
      let at = 0;
      for (const char of segment.say) {
        const from = segment.show[0] + at;
        if (SPOKEN.test(char))
          chars.push({
            char: char.toLowerCase(),
            sentence,
            show: same ? [from, from + char.length] : segment.show,
          });
        at += char.length;
      }
    }
  const words: Word[][] = sentences.map(() => []);
  const bad = new Set<number>();
  let next = 0;
  let matching = true;
  for (const token of tokens) {
    const wanted = [...token.text.toLowerCase()].filter((c) => SPOKEN.test(c));
    if (wanted.length === 0) continue;
    const owned = chars.slice(next, next + wanted.length);
    if (owned.length !== wanted.length || owned.some((c, i) => c.char !== wanted[i])) {
      matching = false;
      break;
    }
    next += wanted.length;
    const first = owned[0]!;
    const last = owned.at(-1)!;
    if (first.sentence !== last.sentence) {
      bad.add(first.sentence).add(last.sentence);
      continue;
    }
    words[first.sentence]!.push({
      startMs: Math.round(token.startMs),
      endMs: Math.round(token.endMs),
      show: [first.show[0], last.show[1]],
    });
  }
  // After a mismatch nothing later can be placed.
  if (!matching || next < chars.length) {
    const from = chars[next]?.sentence ?? sentences.length - 1;
    for (let i = from; i < sentences.length; i++) bad.add(i);
  }
  return words.map((list, i) => {
    const backwards = list.some(
      (w, j) => w.endMs < w.startMs || w.startMs < (list[j - 1]?.startMs ?? w.startMs),
    );
    const instant = list.filter((w) => w.endMs - w.startMs < 20).length;
    return bad.has(i) || backwards || instant * 3 > list.length ? null : list;
  });
}
