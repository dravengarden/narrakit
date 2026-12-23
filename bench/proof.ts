/**
 * Proofreading benchmark over bench/zh.txt.
 *   bun bench/proof.ts prompt <out.txt>          writes the prompt; readings are not included
 *   bun bench/proof.ts score <answer.json> [--list]
 */
import {
  acceptProof,
  parseMarkup,
  proofPrompt,
  resolveZh,
  spoken,
} from "../packages/author/src/index.ts";

const flat = (s: string) => s.replace(/[\s，,。的]/g, "").toLowerCase();
const source = await Bun.file(new URL("zh.txt", import.meta.url)).text();
let group = "";
const rows = source.split("\n").flatMap((line) => {
  if (line.startsWith("## ")) group = line.slice(3);
  return line === "" || line.startsWith("#") ? [] : [{ group, gold: parseMarkup(line) }];
});
const items = rows.map((r, i) => ({
  id: String(i + 1),
  text: r.gold.show,
  open: resolveZh(r.gold.show).unresolved,
}));

const [mode, file] = process.argv.slice(2);
if (mode === "prompt" && file) await Bun.write(file, proofPrompt(items));
else if (mode === "score" && file) {
  const results = acceptProof(items, await Bun.file(file).json());
  const table = new Map<string, number[]>();
  for (const [i, { group, gold }] of rows.entries()) {
    const { accepted, review } = results.get(String(i + 1))!;
    const { segments } = resolveZh(gold.show, [], accepted);
    const count = table.get(group) ?? [0, 0, 0, 0];
    table.set(group, count);
    const pinyin = gold.spans.filter((s) => s.pinyin);
    // A pinyin answer may cover more characters than the reviewed one, so compare by containment.
    const heard = pinyin.every((s) =>
      accepted.some(
        (c) =>
          c.pinyin &&
          c.show[0] <= s.show[0] &&
          s.show[1] <= c.show[1] &&
          ` ${c.pinyin} `.includes(` ${s.pinyin} `),
      ),
    );
    const same = flat(spoken(segments)) === flat(gold.say);
    const slot = review.length > 0 ? 1 : same && heard ? 0 : same ? 2 : 3;
    count[slot]!++;
    if (slot > 0 && process.argv.includes("--list"))
      console.log(
        `${["", "REVIEW", "MISSED", "DIFFERS"][slot]} ${gold.show}\n   got  ${spoken(segments)} ${accepted.map((c) => c.pinyin ?? "").join(" ")} ${review.map((r) => `[${r.quote}: ${r.say} (${r.why})]`).join(" ")}\n   want ${gold.say} ${pinyin.map((s) => s.pinyin).join(" / ")}`,
      );
  }
  for (const [name, c] of table)
    console.log(
      `${name.padEnd(13)} match ${c[0]}  review ${c[1]}  polyphone missed ${c[2]}  differs ${c[3]}`,
    );
} else throw new Error("usage: proof.ts prompt|score <file>");
