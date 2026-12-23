import { expect, test } from "bun:test";
import { checkBundle } from "@narrakit/core";
import { buildBundle, buildScript, type SourceBlock, splitSentences } from "./index.ts";

const blocks: SourceBlock[] = [
  {
    id: "p",
    hash: "p",
    kind: "prose",
    tag: "p",
    text: "先写日志。再改 /etc 页。最后提交。",
    targets: [],
  },
  {
    id: "c",
    hash: "c",
    kind: "code",
    tag: "pre",
    text: "a\nb",
    targets: ["line:1", "line:2"],
  },
];
const readings = [{ id: "p:5", quote: "/etc", say: "E T C", confidence: 1 }];
const beats = { c: [{ targets: ["line:1-2"], say: "防止⟦空转|空转|kong1 zhuan4⟧。" }] };

test("sentences keep their place in the block", () => {
  const text = "一。 二？“三！”four. Five";
  for (const s of splitSentences(text)) expect(text.slice(s.offset).startsWith(s.text)).toBe(true);
  expect(splitSentences(text).map((s) => s.text)).toEqual([
    "一。",
    "二？",
    "“三！”",
    "four.",
    "Five",
  ]);
});

test("nothing undecided, missing, or misplaced gets through", () => {
  const { problems } = buildScript(
    blocks,
    { readings: [], beats: { c: [{ targets: ["line:9"], say: "好。" }] } },
    [],
  );
  expect(problems.join("\n")).toContain("/etc");
  expect(problems.join("\n")).toContain("no target line:9");
  expect(buildScript(blocks, { readings, beats: {} }, []).problems.join()).toContain(
    "has no beats",
  );
});

test("pinyin reaches the engine but not the bundle", () => {
  const { script, problems } = buildScript(blocks, { readings, beats }, []);
  expect(problems).toEqual([]);
  expect(script.chunks[1]!.engineText).toBe("防止{kong1}{zhuan4}。");
  expect(JSON.stringify(script.units)).not.toContain("kong1");
});

test("a sentence without word times still gets a share of the audio", () => {
  const { script } = buildScript(blocks, { readings, beats }, []);
  const chars = [..."先写日志"].map((text, i) => ({
    text,
    startMs: -20 + i * 200,
    endMs: 160 + i * 200,
  }));
  const { bundle, untimed } = buildBundle(
    script,
    [
      {
        startMs: 0,
        durationMs: 3000,
        tokens: [...chars, { text: "错", startMs: 900, endMs: 1100 }],
      },
      { startMs: 3500, durationMs: 1000, tokens: [] },
    ],
    { voice: "d", lang: "zh", audio: { digest: "x", durationMs: 5000 } },
  );
  expect(checkBundle(bundle)).toEqual([]);
  // The first word began inside trimmed silence; that is not a reason to drop the sentence.
  expect(bundle.units[0]!.kind === "prose" && bundle.units[0]!.words.length).toBe(4);
  expect(untimed).toBe(3);
  for (const u of bundle.units) expect(u.endMs - u.startMs).toBeGreaterThan(500);
});
