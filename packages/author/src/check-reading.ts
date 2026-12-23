import { digitsZh, numberZh } from "./numbers-zh.ts";

/** Signs whose loss changes the meaning, with the words that may express them. */
const OPERATORS: readonly (readonly [RegExp, RegExp])[] = [
  [/%/, /百分之|percent/],
  [/\d\s?[–~]\s?\d|\d%?-\d+%/, /到|至|\bto\b/],
  [/≠|!=/, /不等|not equal/],
  [/≤|<=/, /小于等于|小于或等于|不超过|不大于|at most|less than or equal/],
  [/≥|>=/, /大于等于|大于或等于|不小于|至少|at least|greater than or equal/],
  [/<(?!=)/, /小于|低于|少于|less/],
  [/(?<![-=])>(?!=)/, /大于|高于|超过|greater|more/],
  [/≈/, /约|近似|approx|about/],
  [/\^|²|³/, /方|power|squared|cubed/],
  [/(?<![\w\d)])[-−]\d/, /负|minus|negative/],
];

/**
 * Problems with a proposed reading of `show`. This catches lost numbers and signs; it cannot
 * prove that a free-form explanation is true.
 */
export function checkReading(show: string, say: string): string[] {
  const problems: string[] = [];
  if (say.trim() === "") return ["empty reading"];
  if (say.length > Math.max(16, show.length * 6)) problems.push("reading is too long");
  let rest = say.replaceAll("幺", "一").replaceAll("两", "二").replace(/\s+/g, "");
  // Longest first, or the 1 of "1/2^128" would use up the start of 一百二十八.
  const numbers = [...show.matchAll(/\d+(?:,\d{3})*(?:\.\d+)?/g)].map(([n]) => n);
  for (const number of numbers.sort((a, b) => b.length - a.length)) {
    const plain = number.replaceAll(",", "");
    const forms = [
      numberZh(number),
      digitsZh(plain).replace(".", "点"),
      plain,
      numberZh(number).replace(/^十/, "一十"),
    ];
    const hits = forms.map((f) => [rest.indexOf(f), f.length] as const).filter(([i]) => i >= 0);
    const hit = hits.sort((a, b) => a[0] - b[0] || b[1] - a[1])[0];
    // Percentages and fractions may reorder numbers, so consume without requiring order.
    if (hit) rest = `${rest.slice(0, hit[0])}|${rest.slice(hit[0] + hit[1])}`;
    else problems.push(`number ${number} is missing`);
  }
  for (const [sign, words] of OPERATORS)
    if (sign.test(show) && !words.test(say)) problems.push(`sign in "${show}" is not spoken`);
  return problems;
}
