/** Writes the benchmark as JSON lines for the engines: bun bench/export.ts <out.jsonl> */
import { parseMarkup } from "../packages/author/src/index.ts";

const out = process.argv[2];
if (!out) throw new Error("usage: export.ts <out.jsonl>");
const source = await Bun.file(new URL("zh.txt", import.meta.url)).text();
let group = "";
const rows: object[] = [];
for (const line of source.split("\n")) {
  if (line.startsWith("## ")) group = line.slice(3);
  if (line === "" || line.startsWith("#")) continue;
  const { show, say, spans } = parseMarkup(line);
  rows.push({ id: String(rows.length + 1), group, show, say, spans });
}
await Bun.write(out, `${rows.map((r) => JSON.stringify(r)).join("\n")}\n`);
