import { BLOCK_CONTRACT, type Bundle, type Cue, cueAt, seekTo } from "@narrakit/core";
import { painter, prose } from "./prose.ts";
import { type ScrollOptions, scrolling } from "./scroll.ts";

export interface FollowOptions extends ScrollOptions {
  readonly locate: (root: Element, block: string, target?: string) => readonly Element[];
  readonly announce: (root: Element, place: { block: string; target: string } | null) => void;
  /** The host can ignore taps while paused. */
  readonly onSeek?: (ms: number) => void;
  /** For engines exposing CSS highlights without reliable repainting. */
  readonly overlay?: boolean;
}

export interface Follower {
  readonly following: boolean;
  /** One clock sample in milliseconds. Pass a positive rate to interpolate sparse ticks. */
  update(ms: number, rate?: number): void;
  /** Keep the clock sample and replace the page binding. */
  rebind(root?: HTMLElement, container?: HTMLElement | Window): void;
  stopFollowing(): void;
  resumeFollowing(): void;
  destroy(): void;
}

export function bind(root: HTMLElement, bundle: Bundle, options: FollowOptions): Follower {
  const supported = bundle.contract === BLOCK_CONTRACT;
  const caption = document.createElement("div");
  caption.className = "nk-caption";
  caption.setAttribute("aria-hidden", "true");
  caption.hidden = true;
  let abort = new AbortController();
  const scroll = scrolling(options);
  let paint = painter(root, !!options.overlay);
  let current: Cue | undefined;
  let map: ReturnType<typeof prose> | undefined;
  let marked: Element[] = [];
  let announced = false;
  let disposed = false;
  let ms = -1;
  let frame = 0;

  function clear() {
    for (const e of marked) {
      e.removeAttribute("data-nk-active");
      e.removeAttribute("data-nk-lit");
    }
    marked = [];
    map = undefined;
    paint.sentence.clear();
    paint.word.clear();
    caption.hidden = true;
  }
  function end() {
    clear();
    current = undefined;
    if (announced) options.announce(root, null);
    announced = false;
  }
  function word(cue: Cue) {
    const { unit, beat, word } = cue;
    if (unit.kind === "prose") {
      if (!map || !word) paint.word.clear();
      else paint.word.paint(map.slice(unit.offset + word[0], unit.offset + word[1]));
    } else if (beat && !caption.hidden) {
      const [a, b] = word ?? [0, 0];
      const now = document.createElement("b");
      now.textContent = beat.say.slice(a, b);
      caption.replaceChildren(beat.say.slice(0, a), now, beat.say.slice(b));
    }
  }
  function show(cue: Cue) {
    const { unit, beat } = cue;
    const id = unit.block;
    const targets = beat?.targets ?? ["block"];
    options.announce(root, { block: id, target: targets[0] ?? "block" });
    announced = true;
    const block = options.locate(root, id, "block")[0];
    if (!block || block.closest("[data-chrome]")) return;
    if (!block.closest("[data-changed]")) {
      if (unit.kind === "prose") {
        const index = prose(block);
        const end = unit.offset + unit.text.length;
        if (index.text.slice(unit.offset, end) === unit.text) {
          map = index;
          const sentence = index.slice(unit.offset, end);
          scroll.reveal([...sentence.ranges, ...sentence.formulas]);
          paint.sentence.paint(sentence);
          word(cue);
          return;
        }
      } else if (!targets.includes("block")) {
        const groups = targets.map((t) => options.locate(root, id, t));
        if (
          groups.every(
            (g) =>
              g.length && g.every((e) => e !== block && !e.closest("[data-chrome],[data-changed]")),
          )
        ) {
          marked = groups.flat();
          for (const e of marked) e.setAttribute("data-nk-lit", "");
        }
      }
    }
    block.setAttribute("data-nk-active", marked.length ? "part" : "block");
    scroll.reveal(marked.length ? marked : [block]);
    marked.push(block);
    if (beat) {
      if (!caption.parentNode) document.body.append(caption);
      caption.hidden = false;
      word(cue);
    }
  }
  function draw(time: number, force = false) {
    ms = time;
    if (disposed || !supported || document.hidden) return;
    const next = time >= bundle.audio.durationMs ? undefined : cueAt(bundle, time);
    if (!next) {
      if (current) end();
      return;
    }
    if (force || next.unit !== current?.unit || next.beat !== current.beat) {
      clear();
      current = next;
      show(next);
    } else if (next.word !== current.word) {
      current = next;
      word(next);
    }
  }

  function click(event: MouseEvent) {
    const target = event.target;
    if (
      !options.onSeek ||
      !(target instanceof Element) ||
      event.defaultPrevented ||
      getSelection()?.toString() ||
      target.closest("a,button,input,summary,[data-chrome],[contenteditable]")
    )
      return;
    const block = target.closest("[data-block]");
    const id = block?.getAttribute("data-block");
    if (!block || !id || !options.locate(root, id, "block").includes(block)) return;
    let place: string | number | undefined;
    if (!block.closest("[data-changed]")) {
      if (block.getAttribute("data-kind") === "prose") {
        const offset = prose(block).offset(event);
        if (offset >= 0) place = offset;
      } else {
        // Ask the contract which beat contains the tap, including implicit table parts.
        outer: for (const unit of bundle.units) {
          if (unit.block !== id || unit.kind === "prose") continue;
          for (const beat of unit.beats)
            for (const key of beat.targets) {
              if (
                key !== "block" &&
                options.locate(root, id, key).some((e) => e.contains(target))
              ) {
                place = key;
                break outer;
              }
            }
        }
      }
    }
    const at = seekTo(bundle, id, place);
    if (at !== undefined) options.onSeek(at);
  }
  function cancel() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
  }
  function listen(container?: HTMLElement | Window) {
    if (!supported) return;
    const { signal } = abort;
    scroll.listen(signal, container);
    if (options.onSeek) root.addEventListener("click", click, { signal });
    document.addEventListener(
      "visibilitychange",
      () => {
        cancel();
        if (!document.hidden) draw(ms, true);
      },
      { signal },
    );
  }
  listen();

  return {
    get following() {
      return scroll.following;
    },
    stopFollowing: () => scroll.stop(),
    resumeFollowing() {
      if (disposed) return;
      scroll.resume();
      draw(ms, true);
    },
    update(time, rate = 0) {
      cancel();
      draw(time);
      if (disposed || !supported || document.hidden || rate <= 0 || time >= bundle.audio.durationMs)
        return;
      const start = performance.now();
      function tick() {
        const elapsed = performance.now() - start;
        draw(time + Math.min(elapsed, 350) * rate);
        // A stalled host clock must not keep painting during buffering.
        if (!disposed && !document.hidden && elapsed < 350 && ms < bundle.audio.durationMs)
          frame = requestAnimationFrame(tick);
      }
      frame = requestAnimationFrame(tick);
    },
    rebind(next = root, container) {
      if (disposed) return;

      abort.abort();
      end();
      paint.destroy();
      root = next;
      abort = new AbortController();
      paint = painter(root, !!options.overlay);
      listen(container);
      draw(ms, true);
    },
    destroy() {
      disposed = true;
      cancel();
      abort.abort();
      end();
      paint.destroy();
      caption.remove();
    },
  };
}

export const follow = bind;
