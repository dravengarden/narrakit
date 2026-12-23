/**
 * Measures the rule stage against the reviewed readings in bench/zh.txt.
 * Usage: bun bench/rules.ts [--list]
 */
import { parseMarkup, resolveZh, spoken } from "../packages/author/src/index.ts";

const flat = (s: string) => s.replace(/[\s，,。]/g, "").toLowerCase();
const rows = new Map<string, [right: number, open: number, wrong: number]>();
let group = "";
for (const line of (await Bun.file(new URL("zh.txt", import.meta.url)).text()).split("\n")) {
  if (line.startsWith("## ")) {
    group = line.slice(3);
    rows.set(group, [0, 0, 0]);
  }
  if (line === "" || line.startsWith("#")) continue;
  const gold = parseMarkup(line);
  const { segments, unresolved } = resolveZh(gold.show);
  const row = rows.get(group)!;
  // A polyphone looks right as characters; only pinyin shows whether anyone noticed it.
  const silent = gold.spans.some((s) => s.pinyin);
  if (unresolved.length > 0) row[1]++;
  else if (flat(spoken(segments)) === flat(gold.say) && !silent) row[0]++;
  else {
    row[2]++;
    if (process.argv.includes("--list") && !silent)
      console.log(`${group}: ${spoken(segments)}\n   want ${gold.say}`);
  }
}
const total = [0, 0, 0];
for (const [name, row] of rows) {
  console.log(`${name.padEnd(13)} right ${row[0]}  left open ${row[1]}  undetected ${row[2]}`);
  row.forEach((n, i) => {
    total[i]! += n;
  });
}
console.log(`total         right ${total[0]}  left open ${total[1]}  undetected ${total[2]}`);
