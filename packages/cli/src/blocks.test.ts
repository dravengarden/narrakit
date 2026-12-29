import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("blocks and chunks use the document language and reuse prior source ids", async () => {
  const dir = await mkdtemp(join(tmpdir(), "narrakit-"));
  const run = async (...args: string[]) => {
    const proc = Bun.spawn([process.execPath, join(import.meta.dir, "main.ts"), ...args], {
      cwd: dir,
      stdout: "pipe",
      stderr: "pipe",
    });
    const err = await new Response(proc.stderr).text();
    if (await proc.exited) throw new Error(err);
  };
  const write = (file: string, data: unknown) => Bun.write(join(dir, file), JSON.stringify(data));
  const input = {
    contract: 4,
    lang: "en-US",
    blocks: [
      {
        kind: "prose",
        text: "Wait 12 minutes. Then fold.",
        hash: "a",
        id: "a",
        line: 1,
        tag: "p",
        targets: [],
        formulas: [],
      },
    ],
  };
  try {
    await write("input.json", input);
    await write("lex.json", []);
    await write("answers.json", { readings: [], beats: {} });
    const recipe = { reference: "none", engine: "fake", seed: 0 };
    await write("voices.json", {
      en: { ...recipe, id: "english" },
      zh: { ...recipe, id: "chinese" },
    });
    await run("blocks", "input.json", "work", "lex.json");
    await run("chunks", "work", "answers.json", "lex.json", "voices.json");
    expect((await Bun.file(join(dir, "work/english/chunks.jsonl")).json()).text).toBe(
      "Wait twelve minutes. Then fold.",
    );
    await run("blocks", "input.json", "work", "lex.json", "work/script.json");
    expect((await Bun.file(join(dir, "work/author.json")).json()).blocks).toEqual([]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
