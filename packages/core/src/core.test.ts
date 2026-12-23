import { expect, test } from "bun:test";
import { type Bundle, checkBundle, cueAt, isTarget, seekTo, switchVoice } from "./index.ts";

const bundle: Bundle = {
  schema: 1,
  revision: "r1",
  document: "d1",
  script: "s1",
  voice: "a",
  lang: "zh",
  audio: { digest: "a", durationMs: 5000 },
  units: [
    {
      kind: "prose",
      block: "p1",
      blockHash: "h",
      offset: 0,
      text: "代价是 O(n)",
      startMs: 0,
      endMs: 2000,
      segments: [
        { show: [0, 4], say: "代价是 ", by: "text" },
        { show: [4, 8], say: "O n", by: "rule:big-o" },
      ],
      words: [
        { startMs: 100, endMs: 300, show: [0, 1] },
        { startMs: 1000, endMs: 1200, show: [4, 8] },
        { startMs: 1200, endMs: 1500, show: [4, 8] },
      ],
    },
    {
      kind: "code",
      block: "c1",
      blockHash: "h",
      startMs: 2300,
      endMs: 5000,
      beats: [
        { targets: ["line:1-2"], say: "先写日志。", startMs: 2300, endMs: 3400, words: [] },
        { targets: ["line:4"], say: "再提交。", startMs: 3500, endMs: 5000, words: [] },
      ],
    },
  ],
};

test("a valid bundle has no problems", () => {
  expect(checkBundle(bundle)).toEqual([]);
});

test("both spoken tokens of a rewritten formula light the whole formula", () => {
  expect(cueAt(bundle, 1050)?.word).toEqual([4, 8]);
  expect(cueAt(bundle, 1300)?.word).toEqual([4, 8]);
});

test("a pause between units keeps the previous unit; beats follow their start", () => {
  expect(cueAt(bundle, 2100)?.unitIndex).toBe(0);
  expect(cueAt(bundle, 3450)?.beat?.targets).toEqual(["line:1-2"]);
  expect(cueAt(bundle, 3500)?.beat?.targets).toEqual(["line:4"]);
});

test("seeking finds the covering beat, else the start of the block", () => {
  expect(seekTo(bundle, "c1", "line:2")).toBe(2300);
  expect(seekTo(bundle, "c1", "line:4")).toBe(3500);
  expect(seekTo(bundle, "c1", "line:9")).toBe(2300);
  expect(seekTo(bundle, "missing", 3)).toBeUndefined();
});

test("broken coverage, targets and times are reported", () => {
  const [prose, code] = bundle.units;
  if (prose?.kind !== "prose" || code?.kind !== "code") throw new Error("fixture");
  const bad: Bundle = {
    ...bundle,
    units: [
      { ...prose, segments: prose.segments.slice(1) },
      { ...code, startMs: 1500, beats: [{ ...code.beats[0]!, targets: ["line:5-2"] }] },
    ],
  };
  const text = checkBundle(bad).join("\n");
  expect(text).toContain("cover the text in order");
  expect(text).toContain("invalid target line:5-2");
  expect(text).toContain("units[1]: invalid time");
});

test("targets are a closed set", () => {
  for (const ok of ["block", "line:3", "cell:2,1", "node:A", "edge:A>B#2"])
    expect(isTarget(ok)).toBe(true);
  for (const no of ["line:0", "row:x", "edge:A", "#id"]) expect(isTarget(no)).toBe(false);
});

test("switching voice keeps the sentence and the place inside it", () => {
  const slow: Bundle = {
    ...bundle,
    voice: "b",
    audio: { digest: "b", durationMs: 10_000 },
    units: bundle.units.map((u) =>
      u.kind === "prose"
        ? { ...u, startMs: 0, endMs: 4000, words: [] }
        : {
            ...u,
            startMs: 4600,
            endMs: 10_000,
            beats: u.beats.map((b) => ({ ...b, startMs: b.startMs * 2, endMs: b.endMs * 2 })),
          },
    ),
  };
  expect(checkBundle(slow)).toEqual([]);
  expect(switchVoice(bundle, slow, 1000)).toBe(2000);
  expect(switchVoice(bundle, slow, 3500)).toBe(7000);
  // In the pause after a sentence, start the next one rather than replay the last word.
  expect(switchVoice(bundle, slow, 2100)).toBe(4600);
  expect(switchVoice(bundle, { ...slow, script: "other" }, 1000)).toBeUndefined();
});
