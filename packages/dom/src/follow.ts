import { type Bundle, type Cue, cueAt, type Range, seekTo } from "@narrakit/core";
import { type Block, type BlockOptions, readBlocks, targetElements } from "./blocks.ts";

export interface FollowOptions extends BlockOptions {
  /** Called when the reader taps a place that is narrated. */
  readonly onSeek?: (ms: number) => void;
  /** Whether the page may scroll now; also false while the reader scrolls by hand. */
  readonly canScroll?: () => boolean;
  /** Space at the top and bottom the current place should stay out of, in pixels. */
  readonly margin?: number;
}

export interface Follower {
  /** Units whose block was found unchanged on the page, out of all units. */
  readonly bound: readonly [found: number, total: number];
  update(ms: number): void;
  destroy(): void;
}

const HOLD_AFTER_SCROLL_MS = 3500;

/** Rectangles for part of a prose block, one per visual line, in the layer's coordinates. */
function lineBoxes(block: Block, [start, end]: Range, layer: Element): DOMRect[] {
  const from = block.origin[start];
  const to = block.origin[end - 1];
  if (!from || !to) return [];
  const range = document.createRange();
  range.setStart(from[0], from[1]);
  range.setEnd(to[0], to[1] + 1);
  const base = layer.getBoundingClientRect();
  const boxes: DOMRect[] = [];
  for (const r of range.getClientRects()) {
    if (r.width < 0.5) continue;
    const x = r.x - base.x;
    const y = r.y - base.y;
    const last = boxes.at(-1);
    // Inline code and links split a line into several rectangles of different heights.
    if (last && y < last.y + last.height * 0.6 && y + r.height > last.y + last.height * 0.4) {
      const top = Math.min(last.y, y);
      const bottom = Math.max(last.y + last.height, y + r.height);
      const left = Math.min(last.x, x);
      const right = Math.max(last.x + last.width, x + r.width);
      boxes[boxes.length - 1] = new DOMRect(left, top, right - left, bottom - top);
    } else boxes.push(new DOMRect(x, y, r.width, r.height));
  }
  return boxes;
}

/**
 * Draws the current place of a narration onto a page. Text nodes are never split: prose gets boxes
 * in a layer behind the text, other blocks get attributes. A block whose content has changed
 * since the narration was made is not highlighted at all.
 */
export function follow(root: HTMLElement, bundle: Bundle, options: FollowOptions = {}): Follower {
  const byId = new Map(readBlocks(root, options).map((b) => [b.id, b]));
  const find = (unit: Bundle["units"][number]) => {
    const block = byId.get(unit.block);
    return block && block.hash === unit.blockHash ? block : undefined;
  };
  const margin = options.margin ?? 96;
  const abort = new AbortController();
  const { signal } = abort;

  const layer = document.createElement("div");
  layer.className = "nk-layer";
  layer.setAttribute("aria-hidden", "true");
  const caption = document.createElement("div");
  caption.className = "nk-caption";
  caption.setAttribute("aria-hidden", "true");
  caption.hidden = true;
  root.classList.add("nk-root");
  root.prepend(layer);
  document.body.append(caption);

  let marked: Element[] = [];
  let shown = "";
  let word = "";
  let current: Cue | undefined;
  let scrolledAt = Number.NEGATIVE_INFINITY;

  const clear = () => {
    for (const e of marked) {
      e.removeAttribute("data-nk-active");
      e.removeAttribute("data-nk-lit");
    }
    marked = [];
    layer.replaceChildren();
    caption.hidden = true;
  };
  const mark = (e: Element, name: string) => {
    e.setAttribute(name, "");
    marked.push(e);
  };
  const box = (className: string, r: DOMRect) => {
    const e = document.createElement("i");
    e.className = className;
    e.style.cssText = `left:${r.x}px;top:${r.y}px;width:${r.width}px;height:${r.height}px`;
    return e;
  };
  const reveal = (elements: readonly { getBoundingClientRect(): DOMRect }[]) => {
    if (performance.now() - scrolledAt < HOLD_AFTER_SCROLL_MS) return;
    if (options.canScroll?.() === false || elements.length === 0) return;
    const rects = elements.map((e) => e.getBoundingClientRect());
    const top = Math.min(...rects.map((r) => r.top));
    const bottom = Math.max(...rects.map((r) => r.bottom));
    if (top >= margin && bottom <= innerHeight - margin) return;
    const room = innerHeight - 2 * margin;
    // Anything taller than the free area starts at its top; the rest is centred.
    const by = bottom - top > room ? top - margin : (top + bottom - innerHeight) / 2;
    if (Math.abs(by) < 4) return;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    scrollBy({ top: by, behavior: calm ? "auto" : "smooth" });
  };

  const paintWord = (cue: Cue, block: Block) => {
    for (const e of layer.querySelectorAll(".nk-word")) e.remove();
    if (cue.unit.kind === "prose") {
      if (!cue.word) return;
      const at = cue.unit.offset;
      const range: Range = [at + cue.word[0], at + cue.word[1]];
      layer.append(...lineBoxes(block, range, layer).map((r) => box("nk-word", r)));
    } else if (cue.beat) {
      const [a, b] = cue.word ?? [0, 0];
      const say = cue.beat.say;
      const now = document.createElement("b");
      now.textContent = say.slice(a, b);
      caption.replaceChildren(say.slice(0, a), now, say.slice(b));
    }
  };

  const paint = (cue: Cue | undefined, scroll: boolean) => {
    clear();
    const block = cue && find(cue.unit);
    if (!cue || !block) return;
    if (cue.unit.kind === "prose") {
      const { offset, text } = cue.unit;
      const boxes = lineBoxes(block, [offset, offset + text.length], layer);
      const elements = boxes.map((r) => box("nk-sentence", r));
      layer.append(...elements);
      if (scroll) reveal(elements);
    } else {
      const wanted = cue.beat?.targets ?? ["block"];
      const found = wanted.map((t) => targetElements(block, t));
      const lit = found.some((f) => f.length === 0) ? [] : found.flat();
      const whole = lit.length === 0 || wanted.includes("block");
      block.element.setAttribute("data-nk-active", whole ? "block" : "part");
      marked.push(block.element);
      if (!whole) for (const e of lit) mark(e, "data-nk-lit");
      caption.hidden = !cue.beat;
      if (scroll) reveal(whole ? [block.element] : lit);
    }
    paintWord(cue, block);
  };

  const keyOf = (cue: Cue) => `${cue.unitIndex}:${cue.beat ? cue.beat.startMs : ""}`;

  const onScroll = () => {
    scrolledAt = performance.now();
  };
  addEventListener("wheel", onScroll, { passive: true, signal });
  addEventListener("touchmove", onScroll, { passive: true, signal });

  root.addEventListener(
    "click",
    (event) => {
      const target = event.target;
      if (!options.onSeek || !(target instanceof Element)) return;
      if (target.closest("a,button,input,summary,svg") || getSelection()?.toString()) return;
      let found: Block | undefined;
      for (const b of byId.values())
        if (b.element.contains(target) && (!found || found.element.contains(b.element))) found = b;
      if (!found) return;
      let place: number | string | undefined;
      if (found.kind === "prose") {
        const { clientX: x, clientY: y } = event;
        place = found.origin.findIndex(([node, i]) => {
          const range = document.createRange();
          range.setStart(node, i);
          range.setEnd(node, i + 1);
          const r = range.getBoundingClientRect();
          return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
        });
        if (place < 0) return;
      } else {
        for (const [name, elements] of found.targets)
          if (!name.startsWith("col:") && elements.some((e) => e.contains(target))) place ??= name;
      }
      const ms = seekTo(bundle, found.id, place);
      if (ms !== undefined) options.onSeek(ms);
    },
    { signal },
  );

  // Fonts, images, and the reader's settings all move text without a scroll event.
  const resized = new ResizeObserver(() => paint(current, false));
  resized.observe(root);

  return {
    bound: [bundle.units.filter(find).length, bundle.units.length],
    update(ms) {
      current = cueAt(bundle, ms);
      const nextShown = current ? keyOf(current) : "";
      const nextWord = current?.word ? current.word.join("-") : "";
      if (nextShown !== shown) paint(current, true);
      else if (nextWord !== word && current) {
        const block = find(current.unit);
        if (block) paintWord(current, block);
      }
      shown = nextShown;
      word = nextWord;
    },
    destroy() {
      abort.abort();
      resized.disconnect();
      clear();
      layer.remove();
      caption.remove();
      root.classList.remove("nk-root");
    },
  };
}
