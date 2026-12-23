import { checkReading } from "./check-reading.ts";
import type { Correction, Unresolved } from "./resolve.ts";

export interface ProofItem {
  readonly id: string;
  readonly text: string;
  /** Places the rules could not decide; the model must answer each one. */
  readonly open: readonly Unresolved[];
}

export interface ProofResult {
  /** Safe to use. */
  readonly accepted: readonly Correction[];
  /** For a person: low confidence, or an answer that failed a check. */
  readonly review: readonly {
    readonly quote: string;
    readonly say: string;
    readonly why: string;
  }[];
}

export const PROOF_PROMPT_REVISION = "proof-zh-1";

/** The model marks places that would be misread. It is never asked for a rewritten sentence. */
export function proofPrompt(items: readonly ProofItem[]): string {
  return `你是技术有声书的读音校对。下面每一行是一句将交给中文 TTS 朗读的原文。
找出 TTS 可能读错的地方，给出正确读法。不要改写句子，不要解释。

需要标出：
1. 多音字：该词在这句话里容易读错时，给出 pinyin（数字声调，每个字一个音节，空格分隔），say 与原文相同。
2. open 列出的片段：每一个都必须回答。
3. 其他不会按字面读的缩写、符号、数字、命令、文件名。

读法要求：
- 字母逐个读的缩写用空格分开，如 W A L。能当单词读的保持单词。
- 数字写成汉字。端口、错误码、年份逐位读。
- 公式读出完整含义，不能丢掉任何数字或符号。命令只读名称和用途，不逐字符读。
- 普通词语不要标。不确定时 confidence 低于 0.8。

只输出 JSON 数组，每项格式：
{"id":"句子编号","quote":"原文片段，逐字相同","nth":1,"say":"读法","pinyin":"可选","confidence":0.95}
nth 表示该片段在句中第几次出现。

${items.map((i) => JSON.stringify({ id: i.id, text: i.text, open: i.open.map((o) => i.text.slice(...o.show)) })).join("\n")}`;
}

function locate(text: string, quote: string, nth: number): number {
  let at = -1;
  for (let i = 0; i < nth; i++) {
    at = text.indexOf(quote, at + 1);
    if (at < 0) return -1;
  }
  return at;
}

/** Checks the model's answer; nothing it says is trusted until it passes here. */
export function acceptProof(
  items: readonly ProofItem[],
  answer: unknown,
  minConfidence = 0.8,
): Map<string, ProofResult> {
  if (!Array.isArray(answer)) throw new TypeError("proofreader must return an array");
  const accepted = new Map<string, Correction[]>(items.map((i) => [i.id, []]));
  const review = new Map<string, { quote: string; say: string; why: string }[]>(
    items.map((i) => [i.id, []]),
  );
  const byId = new Map(items.map((i) => [i.id, i]));
  for (const raw of answer as Record<string, unknown>[]) {
    const item = byId.get(String(raw?.["id"]));
    if (!item) continue;
    const quote = String(raw["quote"] ?? "");
    const say = String(raw["say"] ?? "").trim();
    const pinyin = typeof raw["pinyin"] === "string" ? raw["pinyin"].trim() : "";
    const reject = (why: string) => review.get(item.id)!.push({ quote, say, why });
    const nth = raw["nth"] === undefined ? 1 : Number(raw["nth"]);
    const start = quote && Number.isInteger(nth) && nth > 0 ? locate(item.text, quote, nth) : -1;
    if (start < 0) {
      reject("quote is not in the sentence");
      continue;
    }
    const show = [start, start + quote.length] as const;
    const list = accepted.get(item.id)!;
    const problems = checkReading(quote, say);
    if (pinyin) {
      const han = [...say].filter((c) => /\p{Script=Han}/u.test(c)).length;
      const syllables = pinyin.split(/\s+/);
      if (syllables.length !== han || syllables.some((p) => !/^[a-zü]{1,6}[1-5]$/.test(p)))
        problems.push("pinyin does not match the characters");
    }
    // Same characters without pinyin changes nothing, so it cannot be a correction.
    if (
      say === quote &&
      !pinyin &&
      !item.open.some((o) => o.show[0] < show[1] && show[0] < o.show[1])
    )
      continue;
    if (!(Number(raw["confidence"]) >= minConfidence)) problems.push("low confidence");
    if (list.some((c) => c.show[0] < show[1] && show[0] < c.show[1])) problems.push("overlaps");
    if (problems.length > 0) reject(problems.join("; "));
    else list.push({ show, say, by: "model", ...(pinyin && { pinyin }) });
  }
  for (const item of items)
    for (const o of item.open)
      if (
        !accepted.get(item.id)!.some((c) => c.show[0] <= o.show[0] && o.show[1] <= c.show[1]) &&
        !review.get(item.id)!.some((r) => r.quote.includes(item.text.slice(...o.show)))
      )
        review
          .get(item.id)!
          .push({ quote: item.text.slice(...o.show), say: "", why: "unanswered" });
  return new Map(
    items.map((i) => [i.id, { accepted: accepted.get(i.id)!, review: review.get(i.id)! }]),
  );
}
