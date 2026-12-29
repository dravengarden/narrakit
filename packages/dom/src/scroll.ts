export interface ScrollOptions {
  /** Defaults to the page viewport. */
  readonly container?: HTMLElement | Window;
  readonly margin?: number;
  readonly canScroll?: () => boolean;
  readonly onFollowing?: (following: boolean) => void;
}

export function scrolling(options: ScrollOptions) {
  let port = options.container ?? window;
  let element = port instanceof HTMLElement ? port : undefined;
  const position = () => element?.scrollTop ?? window.scrollY;
  let expected = 0;
  let following = true;
  let fingers = 0;
  const change = (value: boolean) => {
    if (value === following) return;
    following = value;
    options.onFollowing?.(value);
  };
  const interrupt = () => change(false);
  const pointers = new Set<number>();
  function listen(signal: AbortSignal, container: Window | HTMLElement = port) {
    port = container;
    element = port instanceof HTMLElement ? port : undefined;
    expected = position();
    const passive = { passive: true, signal };
    const capture = { ...passive, capture: true };
    port.addEventListener(
      "scroll",
      () => {
        if (following && Math.abs(position() - expected) > 1) interrupt();
      },
      passive,
    );
    port.addEventListener("wheel", interrupt, passive);
    port.addEventListener("touchmove", interrupt, passive);
    const touch = (event: TouchEvent) => {
      fingers = event.touches.length;
    };
    for (const event of ["touchstart", "touchend", "touchcancel"] as const)
      window.addEventListener(event, touch, capture);
    window.addEventListener(
      "pointerdown",
      (e) => {
        if (e.pointerType === "touch") pointers.add(e.pointerId);
      },
      capture,
    );
    for (const event of ["pointerup", "pointercancel"] as const)
      window.addEventListener(event, (e) => pointers.delete(e.pointerId), capture);
  }
  return {
    listen,
    get following() {
      return following;
    },
    stop: interrupt,
    resume() {
      expected = position();
      change(true);
    },
    reveal(parts: readonly (Element | Range)[]) {
      if (
        !following ||
        fingers ||
        pointers.size ||
        !parts.length ||
        options.canScroll?.() === false
      )
        return;
      const bounds = element?.getBoundingClientRect();
      const start = (bounds?.top ?? 0) + (element?.clientTop ?? 0);
      const height = element?.clientHeight ?? window.innerHeight;
      const margin = Math.min(options.margin ?? 96, height / 3);
      const rects = parts.map((p) => p.getBoundingClientRect());
      const top = Math.min(...rects.map((r) => r.top)) - start;
      const bottom = Math.max(...rects.map((r) => r.bottom)) - start;
      if (top >= margin && bottom <= height - margin) return;
      const by = bottom - top > height - 2 * margin ? top - margin : (top + bottom - height) / 2;
      // Instant even with scroll-behavior:smooth. No running animation can fight a finger.
      if (Math.abs(by) >= 4) {
        port.scrollBy({ top: by, behavior: "instant" });
        expected = position();
      }
    },
  };
}
