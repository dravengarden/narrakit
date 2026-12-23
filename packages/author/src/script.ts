import {
  type Beat,
  type Bundle,
  checkBundle,
  isTarget,
  type ProseUnit,
  type Segment,
  textDigest,
  type Unit,
  type UnitKind,
  type Word,
} from "@narrakit/core";
import { type AlignedToken, projectWords } from "./align.ts";
import { stageKey } from "./key.ts";
import { parseMarkup } from "./markup.ts";
import { acceptProof, type ProofItem } from "./proofread.ts";
import { type AuthoredSegment, type LexiconEntry, resolveZh, spoken } from "./resolve.ts";

/** A block of the page, as written by the host adapter. */
export interface SourceBlock {
  readonly id: string;
  readonly hash: string;
  readonly kind: Exclude<UnitKind, "math" | "image">;
  readonly tag: string;
  readonly text: string;
  readonly targets: readonly string[];
}

/** The part people and models write; everything else is derived from it. */
export interface Authoring {
  /** Proofreading answers, in the format `proofPrompt` asks for. */
  readonly readings: readonly unknown[];
  /** Beats by block id. `say` may contain ⟦shown|spoken|pinyin⟧. An empty list skips the block. */
  readonly beats: Readonly<
    Record<string, readonly { readonly targets: readonly string[]; readonly say: string }[]>
  >;
}

interface Piece {
  readonly unit: number;
  readonly beat?: number;
  readonly segments: readonly AuthoredSegment[];
}

export interface Chunk {
  readonly pieces: readonly Piece[];
  readonly say: string;
  readonly engineText: string;
  readonly pauseMs: number;
}

export interface Script {
  readonly document: string;
  readonly revision: string;
  readonly units: readonly (
    | Omit<ProseUnit, "startMs" | "endMs" | "words">
    | {
        readonly kind: Exclude<UnitKind, "prose">;
        readonly block: string;
        readonly blockHash: string;
        readonly beats: readonly Pick<Beat, "targets" | "say">[];
      }
  )[];
  readonly chunks: readonly Chunk[];
}

const CHUNKING = "chunks-1";
/** Longer passages let the voice drift; shorter ones lose the paragraph's intonation. */
const CHUNK_CHARS = 120;
/** About 30 s of speech, the design's limit for one block. */
const BLOCK_CHARS = 150;

export function splitSentences(text: string): { offset: number; text: string }[] {
  const out: { offset: number; text: string }[] = [];
  for (const m of text.matchAll(/.+?(?:[。！？；…]+[”’」』）)]*|[.?!](?=\s+["“A-Z])|$)/gsu)) {
    const lead = m[0].length - m[0].trimStart().length;
    const body = m[0].trim();
    if (/[\p{L}\p{N}]/u.test(body)) out.push({ offset: m.index + lead, text: body });
  }
  return out;
}

const idOf = (block: SourceBlock, offset: number) => `${block.id}:${offset}`;

/** Sentences for the proofreader, with the places the rules left open. */
export function proofItems(
  blocks: readonly SourceBlock[],
  lexicon: readonly LexiconEntry[],
): ProofItem[] {
  return blocks
    .filter((b) => b.kind === "prose")
    .flatMap((b) =>
      splitSentences(b.text).map((s) => ({
        id: idOf(b, s.offset),
        text: s.text,
        open: resolveZh(s.text, lexicon).unresolved,
      })),
    );
}

function engineText(segments: readonly AuthoredSegment[]): string {
  return segments
    .map((s) => {
      if (!s.pinyin) return s.say;
      const syllables = s.pinyin.split(" ");
      return s.say.replace(/\p{Script=Han}/gu, () => `{${syllables.shift()}}`);
    })
    .join("");
}

/** Joins the page and the authored parts, or lists everything that is still undecided. */
export function buildScript(
  blocks: readonly SourceBlock[],
  authoring: Authoring,
  lexicon: readonly LexiconEntry[],
): { script: Script; problems: string[] } {
  const problems: string[] = [];
  const items = proofItems(blocks, lexicon);
  const known = new Set(items.map((i) => i.id));
  for (const r of authoring.readings as { id?: unknown; quote?: unknown }[])
    if (!known.has(String(r.id)))
      problems.push(`reading for unknown sentence ${r.id} (${r.quote})`);
  for (const id of Object.keys(authoring.beats))
    if (!blocks.some((b) => b.id === id && b.kind !== "prose"))
      problems.push(`beats for unknown block ${id}`);
  const proof = acceptProof(items, authoring.readings);
  const units: Script["units"][number][] = [];
  const chunks: Chunk[] = [];
  const add = (pieces: Piece[], pauseMs: number) => {
    const all = pieces.flatMap((p) => p.segments);
    chunks.push({ pieces, say: spoken(all), engineText: engineText(all), pauseMs });
  };
  for (const block of blocks) {
    const at = { block: block.id, blockHash: block.hash };
    if (block.kind === "prose") {
      let group: Piece[] = [];
      let size = 0;
      for (const s of splitSentences(block.text)) {
        const { accepted, review } = proof.get(idOf(block, s.offset))!;
        for (const r of review) problems.push(`${s.text}\n  ${r.quote} -> ${r.say}: ${r.why}`);
        const { segments, unresolved } = resolveZh(s.text, lexicon, accepted);
        for (const u of unresolved)
          problems.push(`${s.text}\n  undecided: ${s.text.slice(...u.show)}`);
        const length = spoken(segments).length;
        if (group.length > 0 && size + length > CHUNK_CHARS) {
          add(group, 250);
          group = [];
          size = 0;
        }
        group.push({ unit: units.length, segments });
        size += length;
        units.push({
          kind: "prose",
          ...at,
          offset: s.offset,
          text: s.text,
          segments: segments.map(({ show, say, by }) => ({ show, say, by })),
        });
      }
      if (group.length > 0) add(group, /^h\d$/.test(block.tag) ? 650 : 450);
      continue;
    }
    const beats = authoring.beats[block.id];
    if (!beats) {
      problems.push(`${block.kind} ${block.id} has no beats: ${block.text.slice(0, 60)}`);
      continue;
    }
    if (beats.length === 0) continue;
    if (beats.length > 4) problems.push(`${block.id}: more than four beats`);
    let size = 0;
    const kept: Pick<Beat, "targets" | "say">[] = [];
    for (const [i, beat] of beats.entries()) {
      for (const t of beat.targets) {
        const range = /^line:(\d+)-(\d+)$/.exec(t);
        const exists = range
          ? block.targets.includes(`line:${range[1]}`) && block.targets.includes(`line:${range[2]}`)
          : t === "block" || block.targets.includes(t);
        if (!isTarget(t) || !exists) problems.push(`${block.id}: no target ${t}`);
      }
      const { show, spans } = parseMarkup(beat.say);
      const { segments, unresolved } = resolveZh(
        show,
        lexicon,
        spans.map((s) => ({ ...s, by: "human" as const })),
      );
      for (const u of unresolved)
        problems.push(`${block.id}: undecided in beat: ${show.slice(...u.show)}`);
      size += spoken(segments).length;
      kept.push({ targets: beat.targets, say: show });
      add([{ unit: units.length, beat: i, segments }], i === beats.length - 1 ? 550 : 250);
    }
    if (size > BLOCK_CHARS) problems.push(`${block.id}: ${size} characters is over 30 s`);
    units.push({ kind: block.kind, ...at, beats: kept });
  }
  const document = textDigest(blocks.map((b) => b.id).join("\n"));
  const revision = textDigest(
    JSON.stringify([units, chunks.map((c) => [c.engineText, c.pauseMs])]),
  );
  return { script: { document, revision, units, chunks }, problems };
}

export interface VoiceRecipe {
  readonly id: string;
  /** Digest of the frozen reference recording. */
  readonly reference: string;
  readonly engine: string;
  readonly seed: number;
}

export function chunkKey(chunk: Chunk, voice: VoiceRecipe): string {
  return stageKey("audio", {
    chunking: CHUNKING,
    engineText: chunk.engineText,
    voice: `${voice.id}:${voice.reference}`,
    engine: voice.engine,
    params: {},
    seed: voice.seed,
  }).slice(0, 24);
}

export interface SpokenChunk {
  /** Start of this chunk in the finished audio, and its length without the pause. */
  readonly startMs: number;
  readonly durationMs: number;
  /** Aligner tokens relative to the chunk. */
  readonly tokens: readonly AlignedToken[];
}

/** Puts measured times on a script. Returns the bundle and how many pieces lost word timing. */
export function buildBundle(
  script: Script,
  spokenChunks: readonly SpokenChunk[],
  info: { voice: string; lang: string; audio: Bundle["audio"] },
): { bundle: Bundle; untimed: number } {
  type Timed = { startMs: number; endMs: number; words: readonly Word[] };
  const times = new Map<string, Timed>();
  let untimed = 0;
  for (const [i, chunk] of script.chunks.entries()) {
    const audio = spokenChunks[i];
    if (!audio) throw new Error(`chunk ${i} was not synthesized`);
    const end = audio.startMs + audio.durationMs;
    const clamp = (ms: number) => Math.min(end, Math.max(audio.startMs, audio.startMs + ms));
    const projected = projectWords(
      audio.tokens,
      chunk.pieces.map((p) => p.segments as readonly Segment[]),
    );
    // Where each piece ends. Unknown borders are shared out by length between known ones.
    const count = chunk.pieces.length;
    const size = chunk.pieces.map((p) => spoken(p.segments).length);
    const ends: number[] = [];
    let known = audio.startMs;
    for (let j = 0; j < count; ) {
      let k = j;
      while (k < count - 1 && !projected[k + 1]?.[0]) k += 1;
      const next = projected[k + 1]?.[0];
      const border = next ? Math.max(known, clamp(next.startMs)) : end;
      const total = size.slice(j, k + 1).reduce((x, y) => x + y, 0);
      let done = 0;
      const base = known;
      for (; j <= k; j++) {
        done += size[j]!;
        ends.push(Math.round(base + ((border - base) * done) / total));
      }
      known = border;
    }
    let from = audio.startMs;
    for (const [j, piece] of chunk.pieces.entries()) {
      const words = projected[j];
      if (!words) untimed += 1;
      const until = ends[j]!;
      times.set(`${piece.unit}:${piece.beat ?? ""}`, {
        startMs: from,
        endMs: until,
        words: (words ?? []).map((w) => ({
          ...w,
          startMs: Math.min(until, Math.max(from, clamp(w.startMs))),
          endMs: Math.min(until, Math.max(from, clamp(w.endMs))),
        })),
      });
      from = until;
    }
  }
  const units = script.units.map((unit, i): Unit => {
    if (unit.kind === "prose") return { ...unit, ...times.get(`${i}:`)! };
    const beats = unit.beats.map((b, j) => ({ ...b, ...times.get(`${i}:${j}`)! }));
    return { ...unit, startMs: beats[0]!.startMs, endMs: beats.at(-1)!.endMs, beats };
  });
  const body = {
    schema: 1 as const,
    document: script.document,
    script: script.revision,
    ...info,
    units,
  };
  const bundle: Bundle = { ...body, revision: textDigest(JSON.stringify(body)) };
  const problems = checkBundle(bundle);
  if (problems.length > 0) throw new Error(problems.slice(0, 10).join("\n"));
  return { bundle, untimed };
}
