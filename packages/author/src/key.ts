import { createHash } from "node:crypto";

export type Json =
  | string
  | number
  | boolean
  | null
  | readonly Json[]
  | { readonly [k: string]: Json };

function canonical(value: Json): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const object = value as { readonly [k: string]: Json };
  return `{${Object.keys(object)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(object[k]!)}`)
    .join(",")}}`;
}

/** What each stage's output depends on. Leaving one out reuses stale results. */
export interface StageInputs {
  reading: { lang: string; input: Json; spans: Json; model: string; prompt: string };
  beats: {
    lang: string;
    input: Json;
    source: string;
    targets: Json;
    model: string;
    prompt: string;
  };
  audio: {
    chunking: string;
    engineText: string;
    voice: string;
    engine: string;
    params: Json;
    seed: number;
  };
  alignment: { audio: string; say: string; aligner: string };
}

export function stageKey<S extends keyof StageInputs>(stage: S, inputs: StageInputs[S]): string {
  return createHash("sha256")
    .update(canonical([stage, inputs as unknown as Json]))
    .digest("hex");
}
