import type { Range, Segment } from "@narrakit/core";
import { digitsZh, numberZh } from "./numbers-zh.ts";

/** A reviewed reading. `before`/`after` must match the text around the occurrence when given. */
export interface LexiconEntry {
  readonly show: string;
  readonly say: string;
  readonly pinyin?: string;
  readonly before?: RegExp;
  readonly after?: RegExp;
}

/** A reading for one exact place, from a person or an accepted model answer. */
export interface Correction {
  readonly show: Range;
  readonly say: string;
  readonly by: "human" | "model" | "rule:math";
  /** Tone-numbered pinyin, one syllable per character. */
  readonly pinyin?: string;
}

/** Pinyin steers the engine during the build and is dropped from the bundle. */
export interface AuthoredSegment extends Segment {
  readonly pinyin?: string;
}

export interface Unresolved {
  readonly show: Range;
  readonly why: string;
}

export interface Resolution {
  readonly segments: readonly AuthoredSegment[];
  /** Places no stage could decide; these go to the model or a person, never straight to TTS. */
  readonly unresolved: readonly Unresolved[];
}

type Rule = readonly [name: string, pattern: RegExp, say: (m: RegExpExecArray) => string | null];

const spell = (s: string) => [...s].join(" ");
const splitName = (s: string) =>
  s
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim();

const N = String.raw`\d+(?:,\d{3})*(?:\.\d+)?`;
const UNITS: Record<string, string> = {
  ms: "毫秒",
  μs: "微秒",
  µs: "微秒",
  ns: "纳秒",
  s: "秒",
  KB: " K B",
  MB: " M B",
  GB: " G B",
  TB: " T B",
  Hz: "赫兹",
  kHz: "千赫",
  GHz: " G 赫兹",
};
const COMPARE: Record<string, string> = {
  "≤": "小于等于",
  "≥": "大于等于",
  "≠": "不等于",
  "≈": "约等于",
};

/** Closed forms only. Anything that depends on meaning must stay unresolved. */
const RULES_ZH: readonly Rule[] = [
  ["url", /https?:\/\/[^\s，。；）]+/g, () => "链接"],
  [
    "big-o",
    /\bO\((1|n|m|nm|log n|n log n|n[²2^]+2?)\)/g,
    (m) => {
      const inner = m[1] ?? "";
      if (/^n[²^]/.test(inner)) return "O n 平方";
      return `O ${inner === "nm" ? "n m" : inner === "1" ? "一" : inner}`;
    },
  ],
  [
    "date",
    /(?<!\d)((?:19|20)\d{2})-(\d{2})-(\d{2})(?!\d)/g,
    (m) => `${digitsZh(m[1]!)}年${numberZh(m[2]!)}月${numberZh(m[3]!)}日`,
  ],
  [
    "month",
    /(?<![\d-])((?:19|20)\d{2})-(0[1-9]|1[0-2])(?![\d-])/g,
    (m) => `${digitsZh(m[1]!)}年${numberZh(m[2]!)}月`,
  ],
  ["year", /(?<!\d)((?:19|20)\d{2})(?= ?年)/g, (m) => digitsZh(m[1]!)],
  [
    "percent-range",
    new RegExp(`(?<![\\d.])(${N})%?\\s?[–~-]\\s?(${N})%`, "g"),
    (m) => `百分之${numberZh(m[1]!)}到百分之${numberZh(m[2]!)}`,
  ],
  [
    "percent",
    new RegExp(`(?<![\\d.])(-?)(${N})%`, "g"),
    (m) => `${m[1] ? "负" : ""}百分之${numberZh(m[2]!)}`,
  ],
  [
    "version",
    /(?<![\d.])v?(\d+(?:\.\d+){2})(?![\d.])/g,
    (m) => m[1]!.split(".").map(numberZh).join("点"),
  ],
  [
    "code-digits",
    /(?<=(?:端口|错误码|状态码)[^\d，。]{0,4})\d{3,5}(?![\d.])/g,
    (m) => digitsZh(m[0]),
  ],
  ["code-number", /\b([A-Z]{2,5})-(\d+)\b/g, (m) => `${spell(m[1]!)} ${digitsZh(m[2]!)}`],
  [
    "quantity-range",
    new RegExp(`(?<![\\d.])(${N})\\s?[–~]\\s?(${N})`, "g"),
    (m) => `${numberZh(m[1]!)}到${numberZh(m[2]!)}`,
  ],
  [
    "quantity",
    new RegExp(`(?<![\\d.A-Za-z])(${N}) ?(kHz|GHz|Hz|ms|μs|µs|ns|KB|MB|GB|TB|s)\\b`, "g"),
    (m) => numberZh(m[1]!) + UNITS[m[2]!],
  ],
  ["compare", /\s?[≤≥≠≈]\s?/g, (m) => COMPARE[m[0].trim()] ?? null],
  [
    "snake",
    /\b[A-Za-z][A-Za-z\d]*(?:_[A-Za-z\d]+)+\b(?:\(\))?/g,
    (m) => splitName(m[0].replace("()", "")).toLowerCase(),
  ],
  [
    "camel",
    /\b(?:[a-z]+(?:[A-Z][a-z\d]+)+|(?:[A-Z][a-z]+){2,}|(?:[A-Z][a-z]+)+[A-Z]{2,})\b(?:\(\))?/g,
    (m) => splitName(m[0].replace("()", "")),
  ],
  ["call", /\b([a-z]+)\(\)/g, (m) => m[1]!],
  ["initialism", /\b[A-Z]{2,5}\b/g, (m) => spell(m[0])],
  ["shouted-word", /\b[A-Z]{6,}\b/g, (m) => m[0].toLowerCase()],
  [
    "number",
    new RegExp(`(?<![\\d.A-Za-z:-])(${N})(?![\\d.:]*[\\dA-Za-z])`, "g"),
    (m) => numberZh(m[1]!),
  ],
];

const FLAGS: readonly (readonly [why: string, pattern: RegExp])[] = [
  ["command", /\b[a-z][\w-]*(?: --?[A-Za-z][\w-]*(?:[= ][\w./-]+)?)+/g],
  [
    "path-or-address",
    /(?<![\w.])(?:~?\/[\w./-]+|\d+(?:\.\d+){3}(?::\d+)?|\b[\w-]+\.[a-z]{1,4}\b)/g,
  ],
  // Anything that is not a letter, a digit, a space, or ordinary punctuation needs a decision.
  [
    "symbol",
    /(?:\p{Script=Greek}+[A-Za-z]?|::|--+|\b[A-Za-z]+\([^)\p{Script=Han}]*\)|[^\p{L}\p{M}\p{N}\s，。、；：？！“”‘’（）《》「」『』【】—…·,.;:?!'"()-])+/gu,
  ],
  ["digits", /[A-Za-z]*\d[\w.:-]*/g],
];

function literal(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Decides how `text` is read. Earlier stages win: exact corrections, lexicon, then rules.
 * Text that no stage touches is spoken exactly as shown.
 */
export function resolveZh(
  text: string,
  lexicon: readonly LexiconEntry[] = [],
  corrections: readonly Correction[] = [],
): Resolution {
  return resolveText(text, lexicon, corrections, "zh");
}
export function resolveText(
  text: string,
  lexicon: readonly LexiconEntry[] = [],
  corrections: readonly Correction[] = [],
  lang: string,
): Resolution {
  const taken: AuthoredSegment[] = [];
  const free = (s: number, e: number) => taken.every((t) => e <= t.show[0] || t.show[1] <= s);
  const take = (s: number, e: number, say: string, by: string, pinyin?: string) => {
    taken.push({ show: [s, e], say, by, ...(pinyin && { pinyin }) });
  };
  for (const c of corrections) {
    const [s, e] = c.show;
    if (!(0 <= s && s < e && e <= text.length) || !free(s, e))
      throw new RangeError(`correction ${s}-${e} is outside the text or overlaps another`);
    take(s, e, c.say, c.by, c.pinyin);
  }
  for (const entry of [...lexicon].sort((a, b) => b.show.length - a.show.length)) {
    const word = /^[A-Za-z\d]/.test(entry.show) ? "(?<![A-Za-z\\d_])" : "";
    const end = /[A-Za-z\d]$/.test(entry.show) ? "(?![A-Za-z\\d_])" : "";
    for (const m of text.matchAll(new RegExp(word + literal(entry.show) + end, "g"))) {
      const e = m.index + entry.show.length;
      if (entry.before && !entry.before.test(text.slice(0, m.index))) continue;
      if (entry.after && !entry.after.test(text.slice(e))) continue;
      if (free(m.index, e)) take(m.index, e, entry.say, "lexicon", entry.pinyin);
    }
  }
  const unresolved: Unresolved[] = [];
  const open = (s: number, e: number) =>
    free(s, e) && unresolved.every((u) => e <= u.show[0] || u.show[1] <= s);
  // Commands and addresses contain pieces that look like ordinary numbers or names.
  for (const [why, pattern] of FLAGS.slice(0, 2))
    for (const m of text.matchAll(pattern)) {
      const e = m.index + m[0].length;
      if (open(m.index, e) && !/^https?:/.test(text.slice(Math.max(0, m.index - 6)).trimStart()))
        unresolved.push({ show: [m.index, e], why });
    }
  for (const [name, pattern, say] of /^en/i.test(lang) ? RULES_EN : RULES_ZH)
    for (const m of text.matchAll(pattern)) {
      const reading = say(m);
      const e = m.index + m[0].length;
      if (reading !== null && open(m.index, e)) take(m.index, e, reading, `rule:${name}`);
    }
  for (const [why, pattern] of FLAGS.slice(2))
    for (const m of text.matchAll(pattern)) {
      const e = m.index + m[0].length;
      if (open(m.index, e)) unresolved.push({ show: [m.index, e], why });
    }

  taken.sort((a, b) => a.show[0] - b.show[0]);
  const segments: AuthoredSegment[] = [];
  let at = 0;
  for (const t of [...taken, null]) {
    const until = t ? t.show[0] : text.length;
    if (at < until) segments.push({ show: [at, until], say: text.slice(at, until), by: "text" });
    if (t) {
      segments.push(t);
      at = t.show[1];
    }
  }
  unresolved.sort((a, b) => a.show[0] - b.show[0]);
  return { segments, unresolved };
}

export function spoken(segments: readonly Segment[]): string {
  return segments.map((s) => s.say).join("");
}

const small =
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(
    " ",
  );
const tens = "zero ten twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
function cardinal(n: number): string {
  if (n < 20) return small[n]!;
  if (n < 100) return tens[Math.floor(n / 10)]! + (n % 10 ? ` ${cardinal(n % 10)}` : "");
  for (const [scale, name] of [
    [1e9, "billion"],
    [1e6, "million"],
    [1000, "thousand"],
    [100, "hundred"],
  ] as const)
    if (n >= scale)
      return `${cardinal(Math.floor(n / scale))} ${name}${n % scale ? ` ${cardinal(n % scale)}` : ""}`;
  throw new RangeError("invalid number");
}

const RULES_EN: readonly Rule[] = [
  [
    "big-o",
    /\bO\((1|n|m|nm|log n|n log n|n²|n\^2)\)/g,
    (m) =>
      "O " +
      (m[1] === "1" ? "one" : m[1] === "nm" ? "n m" : /^n[²^]/.test(m[1]!) ? "n squared" : m[1]),
  ],
  ["initialism", /\b[A-Z]{2,5}\b/g, (m) => spell(m[0])],
  [
    "number",
    /(?<![\w.:-])(0|[1-9]\d{0,11})(?:\.(\d+))?(%)?(?!\w|[.:]\d)/g,
    (m) =>
      cardinal(Number(m[1])) +
      (m[2] ? ` point ${[...m[2]].map((d) => small[Number(d)]).join(" ")}` : "") +
      (m[3] ? " percent" : ""),
  ],
];

export function mathReading(tex: string, lang: string): string | undefined {
  const clean = tex.trim();
  if (!/^O\((1|n|m|nm|log n|n log n|n²|n\^2)\)$/.test(clean)) return;
  return spoken(resolveText(clean, [], [], lang).segments);
}
