#!/usr/bin/env bun
/**
 * narrakit blocks <list.json> <work> [lexicon.json] [previous-script.json]
 * narrakit draft  <page.html> <selector> <work>                      what still needs a person or model
 * narrakit chunks <work> <authoring.json> <lexicon.json> <voice.json> what to synthesize
 * narrakit bundle <work> <voice.json> <out-base>                     finished audio and bundle
 *
 * Between chunks and bundle, run the engines on <work>/<voice>/chunks.jsonl.
 */
import { mkdir } from "node:fs/promises";
import {
  type AlignedToken,
  type Authoring,
  type BlockList,
  buildBundle,
  buildScript,
  changedBlocks,
  chunkKey,
  type LexiconEntry,
  proofItems,
  proofPrompt,
  type Script,
  type SourceBlock,
  type SpokenChunk,
  source,
  type VoiceRecipe,
} from "@narrakit/author";
import { readBlocks } from "@narrakit/dom";
import { parseHTML } from "linkedom";
import { readWav, trim, writeWav } from "./wav.ts";

const read = (path: string) => Bun.file(path).json();
const write = (path: string, value: unknown) =>
  Bun.write(path, `${JSON.stringify(value, null, 1)}\n`);
const lines = async <T>(path: string): Promise<T[]> =>
  (await Bun.file(path).text())
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as T);
async function run(...command: string[]): Promise<string> {
  const p = Bun.spawn(command, { stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  if (code !== 0) throw new Error(`${command[0]} failed: ${err.slice(-800)}`);
  return out + err;
}

async function selectVoice(path: string, lang: string): Promise<VoiceRecipe> {
  const config = await read(path);
  const language = lang.toLowerCase().split("-")[0]!;
  const voice = config.id ? config : (config[lang] ?? config[language]);
  if (!voice?.id || (voice.lang && voice.lang.toLowerCase().split("-")[0] !== language))
    throw new Error(`No matching voice for ${lang}`);
  return voice;
}

const [mode, ...args] = process.argv.slice(2);
const arg = (i: number): string => {
  const value = args[i];
  if (!value) throw new Error("missing argument; see the usage at the top of main.ts");
  return value;
};

if (mode === "blocks") {
  const [path, work] = [arg(0), arg(1)];
  const input: BlockList = await read(path);
  if (Array.isArray(input)) throw new Error("Expected a versioned block list");
  source(input);
  const delta = args[3] ? changedBlocks(input, (await read(args[3])).sources) : input;
  const lexicon = args[2] ? await read(args[2]) : [];
  const items = proofItems(delta, lexicon);
  await mkdir(work, { recursive: true });
  await write(`${work}/blocks.json`, input);
  await write(`${work}/author.json`, delta);
  await Bun.write(
    `${work}/proof.txt`,
    /^zh/i.test(input.lang) ? proofPrompt(items) : JSON.stringify(items, null, 2),
  );
} else if (mode === "draft") {
  const [page, selector, work] = [arg(0), arg(1), arg(2)];
  const root = parseHTML(await Bun.file(page).text()).document.querySelector(selector);
  if (!root) throw new Error(`${selector} is not on the page`);
  const blocks: SourceBlock[] = readBlocks(root).map((b) => ({
    id: b.id,
    hash: b.hash,
    kind: b.kind,
    tag: b.tag,
    text: b.text,
    targets: [...b.targets.keys()],
  }));
  await mkdir(work, { recursive: true });
  await write(`${work}/blocks.json`, blocks);
  const lexicon: LexiconEntry[] = args[3] ? await read(args[3]) : [];
  await Bun.write(`${work}/proof.txt`, proofPrompt(proofItems(blocks, lexicon)));
  const count = Object.entries(Object.groupBy(blocks, (b) => b.kind));
  console.log(count.map(([k, v]) => `${k} ${v?.length}`).join(", "));
} else if (mode === "chunks") {
  const [work, authoring, lexicon, voicePath] = [arg(0), arg(1), arg(2), arg(3)];

  const { script, problems } = buildScript(
    await read(`${work}/blocks.json`),
    (await read(authoring)) as Authoring,
    (await read(lexicon)) as LexiconEntry[],
  );
  if (problems.length > 0) {
    console.error(problems.join("\n"));
    console.error(`${problems.length} places need a decision; nothing was written.`);
    process.exit(1);
  }
  const voice = await selectVoice(voicePath, script.lang);
  await mkdir(`${work}/${voice.id}`, { recursive: true });
  await write(`${work}/script.json`, script);
  const rows = new Map(
    script.chunks.map((c) => [chunkKey(c, voice), { text: c.engineText, say: c.say }]),
  );
  await Bun.write(
    `${work}/${voice.id}/chunks.jsonl`,
    [...rows].map(([id, c]) => `${JSON.stringify({ id, ...c })}\n`).join(""),
  );
  const chars = script.chunks.reduce((n, c) => n + c.say.length, 0);
  console.log(`${script.units.length} units, ${rows.size} chunks, ${chars} characters`);
} else if (mode === "bundle") {
  const [work, voicePath, base] = [arg(0), arg(1), arg(2)];

  const script: Script = await read(`${work}/script.json`);
  const voice = await selectVoice(voicePath, script.lang ?? "zh");
  const dir = `${work}/${voice.id}`;
  const aligned = new Map(
    (await lines<{ id: string; tokens: AlignedToken[] }>(`${dir}/aligned.jsonl`)).map((r) => [
      r.id,
      r.tokens,
    ]),
  );
  const parts: Int16Array[] = [];
  const chunks: SpokenChunk[] = [];
  let rate = 0;
  let at = 0;
  for (const chunk of script.chunks) {
    const id = chunkKey(chunk, voice);
    const pcm = readWav(await Bun.file(`${dir}/wav/${id}.wav`).bytes());
    if (rate !== 0 && pcm.rate !== rate) throw new Error("chunks have different sample rates");
    rate = pcm.rate;
    const { from, to } = trim(pcm);
    const cut = (from / rate) * 1000;
    const pause = Math.round((chunk.pauseMs * rate) / 1000);
    chunks.push({
      startMs: Math.round((at / rate) * 1000),
      durationMs: Math.floor(((to - from) / rate) * 1000),
      tokens: (aligned.get(id) ?? []).map((t) => ({
        ...t,
        startMs: t.startMs - cut,
        endMs: t.endMs - cut,
      })),
    });
    parts.push(pcm.samples.subarray(from, to), new Int16Array(pause));
    at += to - from + pause;
  }
  const samples = new Int16Array(at);
  let write16 = 0;
  for (const p of parts) {
    samples.set(p, write16);
    write16 += p.length;
  }
  const raw = `${dir}/all.wav`;
  await Bun.write(raw, writeWav({ rate, samples }));
  // Measured first so the second pass is one constant gain, not a moving one.
  const goal = "loudnorm=I=-18:TP=-1.5:LRA=11";
  const report = await run(
    "ffmpeg",
    "-hide_banner",
    "-i",
    raw,
    "-af",
    `${goal}:print_format=json`,
    "-f",
    "null",
    "-",
  );
  const m = JSON.parse(report.slice(report.lastIndexOf("{"), report.lastIndexOf("}") + 1));
  const measured = `measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}`;
  // AAC in MP4 has a seek index and plays on every iPhone; Ogg Opus does not on older ones.
  const audio = `${base}.m4a`;
  await run(
    "ffmpeg",
    "-v",
    "error",
    "-y",
    "-i",
    raw,
    "-af",
    `${goal}:${measured}:linear=true`,
    "-ar",
    String(rate),
    "-ac",
    "1",
    "-c:a",
    "aac",
    "-b:a",
    "80k",
    "-movflags",
    "+faststart",
    "-map_metadata",
    "-1",
    "-fflags",
    "+bitexact",
    audio,
  );
  const digest = new Bun.CryptoHasher("sha256").update(await Bun.file(audio).bytes()).digest("hex");
  const { bundle, untimed } = buildBundle(script, chunks, {
    voice: voice.id,
    lang: script.lang ?? "zh",
    audio: { digest, durationMs: Math.round((at / rate) * 1000) },
  });
  await Bun.write(`${base}.json`, `${JSON.stringify(bundle)}\n`);
  const pieces = script.chunks.reduce((n, c) => n + c.pieces.length, 0);
  console.log(
    `${(bundle.audio.durationMs / 1000).toFixed(0)} s, ${pieces - untimed}/${pieces} pieces have word timing, input ${m.input_i} LUFS`,
  );
} else throw new Error("usage: narrakit blocks|draft|chunks|bundle ...");
