import { expect, test } from "bun:test";
import { cueAt } from "@narrakit/core";
import {
  type BlockList,
  buildBundle,
  buildScript,
  changedBlocks,
  chunkKey,
  proofItems,
} from "./index.ts";

type Block = BlockList["blocks"][number];
function block(kind: Block["kind"], text: string, id: string = kind): Block {
  return { id, hash: id, kind, tag: "p", text, targets: [], line: 7, formulas: [] };
}
function list(...blocks: Block[]): BlockList {
  return { contract: 4, lang: "zh-Hans", blocks };
}
const empty = { readings: [], beats: {} };
const diagram = {
  ...block("component", "图示"),
  targets: ["node:A", "group:flow", "edge:A>B#2"].map((key) => ({ key, label: key })),
};
const code = block("code", "a\n\nb");
const table = block("table", "A\tB\n一\t二\n三\t四");

test("contract, language and canonical formula positions survive authoring", () => {
  const prose = {
    ...block("prose", "看𠀀。\uFFFC。再看\uFFFC。"),
    formulas: [
      { at: 4, tex: "O(nm)" },
      { at: 8, tex: "\\frac{a}{b}" },
    ],
  };
  const input = list(prose, block("math", "O(n^2)"), block("image", "折纸"));
  expect(() => proofItems({ ...input, contract: 5 }, [])).toThrow("contract 5");
  expect(() => proofItems(list({ ...prose, formulas: [{ at: 2, tex: "b" }] }), [])).toThrow(
    "offset",
  );
  const pending = buildScript(input, empty, []);
  expect(pending.problems.join()).toContain("prose:8");
  expect(JSON.stringify(pending.script.chunks)).not.toContain("frac");
  const { script, problems } = buildScript(
    input,
    { ...empty, formulas: { "prose:8": "b 分之 a" } },
    [],
  );
  expect(problems).toEqual([]);
  expect(script.chunks.map((c) => c.engineText)).toEqual([
    "看𠀀。O n m。再看b 分之 a。",
    "O n 平方",
    "折纸",
  ]);
  expect(script.units[1]).toMatchObject({
    offset: 4,
    text: "\uFFFC。",
    segments: [
      { show: [0, 1], say: "O n m" },
      { show: [1, 2], say: "。" },
    ],
  });
  expect(buildScript(list(block("math", "x^2")), empty, []).problems.join()).toContain(
    "has no beats",
  );
});

test("the language drives prose and beats, silence overrides the fallback", () => {
  const input = list(
    block("prose", "42 次。"),
    diagram,
    { ...diagram, id: "second", spoken: "12 次。" },
    { ...diagram, id: "third", spoken: "" },
  );
  const read = (lang: string) =>
    buildScript({ ...input, lang }, empty, []).script.chunks.map((c) => c.say);
  expect(read("zh")).toEqual(["四十二 次。", "图示", "十二 次。"]);
  expect(read("en-US")).toEqual(["forty two 次。", "图示", "twelve 次。"]);
  expect(buildScript(list(code), empty, []).script.chunks).toEqual([]);
});

test("only declared parts and in-range implicit targets reach a cue", () => {
  const beats = (...targets: string[]) => [{ say: "这里。", targets }];
  const input = list(code, table, diagram);
  const { script, problems } = buildScript(
    input,
    {
      readings: [],
      beats: {
        code: beats("line:1-3", "line:2"),
        table: beats("cell:2,2", "row:1", "col:2"),
        component: beats("node:A", "group:flow", "edge:A>B#2"),
      },
    },
    [],
  );
  expect(problems).toEqual([]);
  const { bundle } = buildBundle(
    script,
    script.chunks.map((_, i) => ({ startMs: i * 500, durationMs: 400, tokens: [] })),
    { voice: "fake", lang: "en", audio: { durationMs: 1500, digest: "test" } },
  );
  expect(bundle.contract).toBe(4);
  expect(bundle.lang).toBe("zh-Hans");
  expect(cueAt(bundle, 1100)).toMatchObject({
    unit: { block: "component" },
    beat: { targets: ["node:A", "group:flow", "edge:A>B#2"] },
  });
  for (const [b, targets] of [
    [code, ["line:3-2", "line:4", "line:1-4", "row:1"]],
    [table, ["row:3", "col:3", "cell:0,1", "cell:2,3", "line:1"]],
    [diagram, ["node:B", "edge:A>B#1", "row:1"]],
  ] as const) {
    for (const t of targets)
      expect(
        buildScript(list(b), { readings: [], beats: { [b.id]: beats(t) } }, []).problems.join(),
      ).toContain(`${b.id} line 7: no target ${t}`);
  }
});

test("one edited paragraph requires one new proof and one fake synthesis", () => {
  const a = block("prose", "开始。", "a");
  const b = block("prose", "停。", "b");
  const c = block("prose", "结束。", "c");
  const before = buildScript(list(a, b), empty, []).script;
  const after = list({ ...a, line: 10 }, c);
  expect(proofItems(changedBlocks(after, before.sources), []).map((i) => i.id)).toEqual(["c:0"]);
  const cache = new Set<string>();
  const speak = (script: typeof before) =>
    script.chunks.flatMap((chunk) => {
      const key = chunkKey(chunk, { id: "test", reference: "empty", engine: "fake", seed: 1 });
      if (cache.has(key)) return [];
      cache.add(key);
      return [chunk.say];
    });
  expect(speak(before)).toEqual(["开始。", "停。"]);
  expect(speak(buildScript(after, empty, []).script)).toEqual(["结束。"]);
  const original = buildScript(list(diagram), empty, []).script;
  expect(changedBlocks(list({ ...diagram, spoken: "改。" }), original.sources).blocks).toHaveLength(
    1,
  );
});
