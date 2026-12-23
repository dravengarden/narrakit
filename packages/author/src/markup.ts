import type { Range } from "@narrakit/core";

export interface MarkedSpan {
  readonly show: Range;
  readonly say: string;
  /** Tone-numbered pinyin, one syllable per character, when the characters alone are ambiguous. */
  readonly pinyin?: string;
}

export interface MarkedSentence {
  /** What the reader sees. */
  readonly show: string;
  /** What a careful narrator says. */
  readonly say: string;
  readonly spans: readonly MarkedSpan[];
}

/** Parses `代价是 ⟦O(n)|O n⟧。`: a shown form, its reading, and optional pinyin. */
export function parseMarkup(source: string): MarkedSentence {
  let show = "";
  let say = "";
  const spans: MarkedSpan[] = [];
  let at = 0;
  for (const m of source.matchAll(/⟦([^⟦⟧|]+)\|([^⟦⟧|]+)(?:\|([a-z\d ]+))?⟧/g)) {
    const plain = source.slice(at, m.index);
    show += plain;
    say += plain;
    spans.push({
      show: [show.length, show.length + m[1]!.length],
      say: m[2]!,
      ...(m[3] && { pinyin: m[3] }),
    });
    show += m[1];
    say += m[2];
    at = m.index + m[0].length;
  }
  show += source.slice(at);
  say += source.slice(at);
  if (/[⟦⟧]/.test(show)) throw new SyntaxError(`unbalanced reading mark: ${source}`);
  return { show, say, spans };
}
