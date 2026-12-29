import { BLOCK_CONTRACT, componentKey, isTarget, textDigest, type UnitKind } from "@narrakit/core";

export interface SourceBlock {
  readonly id: string;
  readonly hash: string;
  readonly kind: UnitKind;
  readonly tag: string;
  readonly text: string;
  readonly targets: readonly string[];
  readonly line?: number;
  readonly spoken?: string;
  readonly formulas?: readonly { readonly at: number; readonly tex: string }[];
}

export interface BlockList {
  readonly contract: number;
  readonly lang: string;
  readonly blocks: readonly (Omit<SourceBlock, "targets" | "kind"> & {
    readonly kind: Exclude<UnitKind, "diagram">;
    readonly line: number;
    readonly targets: readonly { readonly key: string; readonly label: string }[];
    readonly formulas: NonNullable<SourceBlock["formulas"]>;
  })[];
}

export type Input = BlockList | readonly SourceBlock[];

export function source(input: Input) {
  if (Array.isArray(input))
    return { blocks: input as readonly SourceBlock[], lang: "zh", contract: undefined };
  const list = input as BlockList;
  if (list.contract !== BLOCK_CONTRACT)
    throw new Error(`Unsupported block contract ${list.contract}, expected ${BLOCK_CONTRACT}`);
  if (!/^(zh|en)(-|$)/i.test(list.lang))
    throw new Error(`Unsupported narration language ${list.lang}`);
  const ids = new Set<string>();
  const blocks = list.blocks.map((b) => {
    if (ids.has(b.id)) throw new Error(`Duplicate block ${b.id} at line ${b.line}`);
    ids.add(b.id);
    const positions = new Set<number>();
    for (const f of b.formulas) {
      if (!Number.isInteger(f.at) || b.text[f.at] !== "\uFFFC" || positions.has(f.at))
        throw new Error(`${b.id} line ${b.line}: invalid formula offset ${f.at}`);
      positions.add(f.at);
    }
    return { ...b, targets: b.targets.map((t) => t.key) };
  });
  return { blocks: blocks as readonly SourceBlock[], lang: list.lang, contract: list.contract };
}

// Content ids omit the narrator's draft and the target set. Line shifts alone are harmless.
export function sourceKeys(input: Input) {
  const { lang, contract } = source(input);
  const blocks = "blocks" in input ? input.blocks : input;
  return Object.fromEntries(
    blocks.map(({ line: _, ...b }) => [b.id, textDigest(JSON.stringify([contract, lang, b]))]),
  );
}

export function changedBlocks(
  input: BlockList,
  previous: Readonly<Record<string, string>>,
): BlockList {
  const keys = sourceKeys(input);
  return { ...input, blocks: input.blocks.filter((b) => keys[b.id] !== previous[b.id]) };
}

export function offers(b: SourceBlock, t: string): boolean {
  if (t === "block") return true;
  if (b.kind === "component") return componentKey(t) && b.targets.includes(t);
  if (!isTarget(t)) return false;
  if (b.line === undefined) {
    const range = /^line:(\d+)-(\d+)$/.exec(t);
    return range
      ? b.targets.includes(`line:${range[1]}`) && b.targets.includes(`line:${range[2]}`)
      : b.targets.includes(t);
  }
  if (b.kind === "code") {
    const m = /^line:(\d+)(?:-(\d+))?$/.exec(t);
    return !!m && Number(m[2] ?? m[1]) <= b.text.split("\n").length;
  }
  if (b.kind !== "table") return false;
  // Canonical Markdown tables have one header row. The list has no header count.
  const rows = b.text.split("\n").map((row) => row.split("\t").length);
  const [kind, n, c] = t.split(/[:,]/);
  if (kind === "col") return rows.some((width) => width >= Number(n));
  return (kind === "row" || kind === "cell") && (rows[Number(n)] ?? 0) >= Number(c ?? 1);
}
