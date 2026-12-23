import { textDigest } from "@narrakit/core";

export type BlockKind = "prose" | "code" | "table" | "diagram";

export interface Block {
  /** Digest of the content plus its occurrence, so moving a block keeps its id. */
  readonly id: string;
  readonly hash: string;
  readonly kind: BlockKind;
  /** Lowercase tag name, so a pause can follow a heading. */
  readonly tag: string;
  /** Canonical text: visible text with collapsed spaces, or a listing of targets. */
  readonly text: string;
  /** Every place a beat may point to, besides "block". */
  readonly targets: ReadonlyMap<string, readonly Element[]>;
  readonly element: Element;
  /** For prose: where each UTF-16 unit of `text` comes from. */
  readonly origin: readonly (readonly [node: Text, offset: number])[];
}

export interface BlockOptions {
  /** Elements that are never read, such as buttons the host adds. */
  readonly skip?: string;
}

const PROSE = "h1,h2,h3,h4,h5,h6,p,li,blockquote,dt,dd,figcaption";
const SKIP = "script,style,noscript,template,button,svg,[aria-hidden=true],.katex-mathml";

function proseText(root: Element, skip: string) {
  let text = "";
  const origin: [Text, number][] = [];
  const visit = (node: Node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) {
        const data = (child as Text).data;
        for (let i = 0; i < data.length; i++) {
          const space = /\s/.test(data[i]!);
          if (space && (text === "" || text.endsWith(" "))) continue;
          text += space ? " " : data[i];
          origin.push([child as Text, i]);
        }
      } else if (child.nodeType === 1) {
        const element = child as Element;
        // Nested blocks are read on their own.
        if (!element.matches(`${PROSE},pre,table,${skip}`)) visit(element);
      }
    }
  };
  visit(root);
  if (text.endsWith(" ")) {
    text = text.slice(0, -1);
    origin.pop();
  }
  return { text, origin };
}

function codeTargets(pre: Element) {
  const targets = new Map<string, Element[]>();
  const lines = [...pre.querySelectorAll(".line")];
  for (const [i, line] of lines.entries()) targets.set(`line:${i + 1}`, [line]);
  return { text: (pre.textContent ?? "").replace(/\n+$/, ""), targets };
}

function tableTargets(table: Element) {
  const targets = new Map<string, Element[]>();
  const add = (key: string, e: Element) => targets.set(key, [...(targets.get(key) ?? []), e]);
  const text: string[] = [];
  // The header is row 0 of the text but not a numbered row: "row:1" is the first row of data.
  const rows = [...table.querySelectorAll("tr")];
  let n = 0;
  for (const row of rows) {
    const cells = [...row.children];
    const header = cells.every((c) => c.localName === "th");
    if (!header) n += 1;
    for (const [i, cell] of cells.entries()) {
      add(`col:${i + 1}`, cell);
      if (header) continue;
      add(`row:${n}`, cell);
      add(`cell:${n},${i + 1}`, cell);
    }
    text.push(cells.map((c) => (c.textContent ?? "").replace(/\s+/g, " ").trim()).join("\t"));
  }
  return { text: text.join("\n"), targets };
}

function diagramTargets(root: Element) {
  const targets = new Map<string, Element[]>();
  const text: string[] = [];
  for (const node of root.querySelectorAll("g.node[data-id]")) {
    const id = node.getAttribute("data-id")!;
    targets.set(`node:${id}`, [node]);
    text.push(`${id}: ${(node.getAttribute("data-label") ?? "").replace(/\s+/g, " ")}`);
  }
  const count = new Map<string, number>();
  for (const edge of root.querySelectorAll("path.edge[data-from][data-to]")) {
    const name = `${edge.getAttribute("data-from")}>${edge.getAttribute("data-to")}`;
    const nth = (count.get(name) ?? 0) + 1;
    count.set(name, nth);
    targets.set(nth === 1 ? `edge:${name}` : `edge:${name}#${nth}`, [edge]);
    text.push(name);
  }
  return { text: text.join("\n"), targets };
}

/**
 * Reads an article's blocks in order. The build and the browser both call this function, so the
 * text a narration was made from and the text it is bound to cannot be computed differently.
 */
export function readBlocks(root: Element, options: BlockOptions = {}): Block[] {
  const skip = options.skip ? `${SKIP},${options.skip}` : SKIP;
  const blocks: Block[] = [];
  const seen = new Map<string, number>();
  const push = (
    kind: BlockKind,
    element: Element,
    text: string,
    targets: Block["targets"] = new Map(),
    origin: Block["origin"] = [],
  ) => {
    if (text === "") return;
    const hash = textDigest(`${kind}\n${text}`);
    const nth = (seen.get(hash) ?? 0) + 1;
    seen.set(hash, nth);
    const id = nth === 1 ? hash : `${hash}.${nth}`;
    blocks.push({ id, hash, kind, tag: element.localName, text, targets, element, origin });
  };
  const visit = (element: Element) => {
    for (const child of element.children) {
      const svg = child.localName === "svg" && child.querySelector("g.node[data-id]");
      if (svg) {
        const { text, targets } = diagramTargets(child);
        push("diagram", child, text, targets);
      } else if (child.matches(skip)) {
      } else if (child.localName === "pre") {
        const { text, targets } = codeTargets(child);
        push("code", child, text, targets);
      } else if (child.localName === "table") {
        const { text, targets } = tableTargets(child);
        push("table", child, text, targets);
      } else {
        if (child.matches(PROSE)) {
          const { text, origin } = proseText(child, skip);
          push("prose", child, text, undefined, origin);
        }
        visit(child);
      }
    }
  };
  visit(root);
  return blocks;
}

/** Elements for a target such as `line:3-5`; empty when any part of it does not exist. */
export function targetElements(block: Block, target: string): readonly Element[] {
  if (target === "block") return [block.element];
  const range = /^line:(\d+)-(\d+)$/.exec(target);
  if (!range) return block.targets.get(target) ?? [];
  const out: Element[] = [];
  for (let n = Number(range[1]); n <= Number(range[2]); n++) {
    const line = block.targets.get(`line:${n}`);
    if (!line) return [];
    out.push(...line);
  }
  return out;
}
