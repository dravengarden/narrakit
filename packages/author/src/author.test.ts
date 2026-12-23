import { expect, test } from "bun:test";
import {
  acceptProof,
  checkReading,
  numberZh,
  parseMarkup,
  projectWords,
  resolveZh,
  spoken,
  stageKey,
} from "./index.ts";

const say = (text: string) => spoken(resolveZh(text).segments);
const open = (text: string) => resolveZh(text).unresolved.map((u) => text.slice(...u.show));

test("Chinese cardinals", () => {
  const cases: [string, string][] = [
    ["0", "零"],
    ["10", "十"],
    ["105", "一百零五"],
    ["110", "一百一十"],
    ["1005", "一千零五"],
    ["30,000", "三万"],
    ["10500", "一万零五百"],
    ["100000005", "一亿零五"],
    ["0.79", "零点七九"],
  ];
  for (const [n, zh] of cases) expect(numberZh(n)).toBe(zh);
});

test("closed forms are read by rule", () => {
  expect(say("仅 17–25%，平均 0.79%。")).toBe("仅 百分之十七到百分之二十五，平均 百分之零点七九。");
  expect(say("EIP-4844 在 2024-03 上线。")).toBe("E I P 四八四四 在 二零二四年三月 上线。");
  expect(say("升级到 v3.2.1。")).toBe("升级到 三点二点一。");
  expect(say("复杂度是 O(n log n)。")).toBe("复杂度是 O n log n。");
  expect(say("调用 run_turn() 和 CostTracker。")).toBe("调用 run turn 和 Cost Tracker。");
  expect(say("延迟 350 ms，占 5 GB。")).toBe("延迟 三百五十毫秒，占 五 G B。");
});

test("what depends on meaning is left open, not guessed", () => {
  expect(open("业绩差 → 卖压。")).toEqual(["→"]);
  expect(open("运行 ss -tlnp 看端口。")).toEqual(["ss -tlnp"]);
  expect(open("监听 127.0.0.1:50443。")).toEqual(["127.0.0.1:50443"]);
  expect(open("先写日志，再改数据页。")).toEqual([]);
});

test("segments always cover the text", () => {
  const text = "把 WAL 从 v1.2.3 升到 v2.0.0 → 完成 100%。";
  let at = 0;
  for (const s of resolveZh(text).segments) {
    expect(s.show[0]).toBe(at);
    at = s.show[1];
  }
  expect(at).toBe(text.length);
});

test("a correction beats the lexicon, and the lexicon beats rules", () => {
  const lexicon = [
    { show: "GA", say: "正式发布" },
    { show: "行", say: "航", before: /加$/ },
  ];
  const text = "GA 之后加行锁";
  expect(spoken(resolveZh(text, lexicon).segments)).toBe("正式发布 之后加航锁");
  expect(
    spoken(resolveZh(text, lexicon, [{ show: [0, 2], say: "G A", by: "human" }]).segments),
  ).toBe("G A 之后加航锁");
  expect(() => resolveZh(text, [], [{ show: [0, 99], say: "x", by: "model" }])).toThrow(RangeError);
});

test("readings that lose a number or sign are rejected", () => {
  expect(checkReading("17–25%", "百分之十七到二十五")).toEqual([]);
  expect(checkReading("2^32", "二的三十二次方")).toEqual([]);
  expect(checkReading("1/2^128", "二的一百二十八次方分之一")).toEqual([]);
  expect(checkReading("2^32", "二百三十二")).not.toEqual([]);
  expect(checkReading("17–25%", "百分之十七，二十五")).not.toEqual([]);
  expect(checkReading("a >= 5", "a 小于五")).not.toEqual([]);
  expect(checkReading("x", "这个变量代表很多很多很多很多很多东西")).toContain(
    "reading is too long",
  );
});

test("aligned tokens light the shown text; a rewritten span lights whole", () => {
  const { segments } = resolveZh("代价是 O(n)。");
  const token = (text: string, startMs: number) => ({ text, startMs, endMs: startMs + 80 });
  const tokens = ["代", "价", "是", "O", "n"].map((t, i) => token(t, i * 100));
  expect(projectWords(tokens, [segments])[0]?.map((w) => w.show)).toEqual([
    [0, 1],
    [1, 2],
    [2, 3],
    [4, 8],
    [4, 8],
  ]);
});

test("a mismatch only degrades the sentences it can affect", () => {
  const a = resolveZh("先写。").segments;
  const b = resolveZh("再改。").segments;
  const token = (text: string, startMs: number) => ({ text, startMs, endMs: startMs + 80 });
  const good = [token("先", 0), token("写", 100)];
  const result = projectWords([...good, token("错", 200)], [a, b]);
  expect(result[0]).toHaveLength(2);
  expect(result[1]).toBeNull();
  // An aligner that merges across the boundary makes both sentences untrustworthy.
  expect(projectWords([token("先", 0), token("写再", 100), token("改", 200)], [a, b])).toEqual([
    null,
    null,
  ]);
});

test("characters outside the BMP keep UTF-16 offsets", () => {
  const { segments } = resolveZh("𠮷好");
  const tokens = [
    { text: "𠮷", startMs: 0, endMs: 90 },
    { text: "好", startMs: 90, endMs: 180 },
  ];
  expect(projectWords(tokens, [segments])[0]?.map((w) => w.show)).toEqual([
    [0, 2],
    [2, 3],
  ]);
});

test("stage keys ignore property order and separate stages", () => {
  const base = { audio: "a", say: "b", aligner: "c" };
  expect(stageKey("alignment", base)).toBe(
    stageKey("alignment", { aligner: "c", say: "b", audio: "a" }),
  );
  expect(stageKey("alignment", base)).not.toBe(stageKey("alignment", { ...base, aligner: "d" }));
});

test("reading marks", () => {
  expect(parseMarkup("代价是 ⟦O(n)|O n⟧。")).toMatchObject({
    show: "代价是 O(n)。",
    say: "代价是 O n。",
    spans: [{ show: [4, 8], say: "O n" }],
  });
  expect(() => parseMarkup("⟦坏")).toThrow(SyntaxError);
});

test("a proofreader's answer is checked before use", () => {
  const text = "重放 17–25% 的日志 → 完成";
  const items = [{ id: "1", text, open: resolveZh(text).unresolved }];
  const row = (quote: string, say: string, extra = {}) => ({
    id: "1",
    quote,
    say,
    confidence: 0.9,
    ...extra,
  });
  const result = acceptProof(items, [
    row("重放", "重放", { pinyin: "chong2 fang4" }),
    row("17–25%", "百分之十七"),
    row("不存在", "x"),
    row("日志", "日志", { pinyin: "ri4" }),
  ]).get("1")!;
  expect(result.accepted).toEqual([
    { show: [0, 2], say: "重放", by: "model", pinyin: "chong2 fang4" },
  ]);
  const why = result.review.map((r) => r.why).join("\n");
  for (const part of ["number 25", "not in the sentence", "pinyin does not match", "unanswered"])
    expect(why).toContain(part);
});

test("unknown symbols are never passed through silently", () => {
  for (const text of ["延迟 ↓", "用 std::move", "加 --dry-run", "误差 ±2%", "P(A) 很小"])
    expect(resolveZh(text).unresolved.length).toBeGreaterThan(0);
});
