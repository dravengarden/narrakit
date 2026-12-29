/** One entry per canonical UTF-16 unit. Never span chrome, nested blocks or math with a range. */
type Point = { node: Text; offset: number } | { element: Element };

export function prose(block: Element) {
  let text = "";
  const points: Point[] = [];
  const append = (c: string, point: Point) => {
    if (/\s/u.test(c)) {
      if (!text || text.endsWith(" ")) return;
      text += " ";
    } else text += c;
    points.push(point);
  };
  const visit = (parent: Element) => {
    for (const node of parent.childNodes) {
      if (node instanceof Text) {
        for (let i = 0; i < node.length; i++) append(node.data[i]!, { node, offset: i });
      } else if (
        node instanceof Element &&
        !node.matches("[data-block],[data-chrome],svg,img,script,style,template")
      ) {
        if (node.hasAttribute("data-formula")) append("\uFFFC", { element: node });
        else if (node.localName === "br") append(" ", { element: node });
        else visit(node);
      }
    }
  };
  visit(block);
  return {
    text: text.trimEnd(),
    slice(start: number, end: number) {
      const ranges: Range[] = [];
      const formulas: Element[] = [];
      for (let i = start; i < end; i++) {
        const p = points[i];
        if (!p) break;
        if ("element" in p) {
          if (p.element.hasAttribute("data-formula")) formulas.push(p.element);
          continue;
        }
        const range = new Range();
        range.setStart(p.node, p.offset);
        let last = p.offset;
        while (i + 1 < end) {
          const next = points[i + 1];
          if (!next || !("node" in next) || next.node !== p.node) break;
          last = next.offset;
          i++;
        }
        range.setEnd(p.node, last + 1);
        ranges.push(range);
      }
      return { ranges, formulas };
    },
    offset(event: MouseEvent) {
      const { clientX: x, clientY: y } = event;
      const caret = document.caretPositionFromPoint?.(x, y);
      const legacy = caret ? null : document.caretRangeFromPoint?.(x, y);
      const node = caret?.offsetNode ?? legacy?.startContainer;
      const offset = caret?.offset ?? legacy?.startOffset;
      return points.findIndex((p) => "node" in p && p.node === node && p.offset === offset);
    },
  };
}

type Slice = ReturnType<ReturnType<typeof prose>["slice"]>;

/** Each player removes only its own ranges from the document's shared registry. */
export function painter(root: HTMLElement, overlay: boolean) {
  const native = !overlay && globalThis.CSS?.highlights && typeof Highlight === "function";
  const layer = document.createElement("div");
  layer.className = "nk-layer";
  layer.setAttribute("aria-hidden", "true");
  layer.setAttribute("data-chrome", "");
  function brush(name: string) {
    const attribute = `data-${name}`;
    let previous: Slice | undefined;
    let highlight: Highlight | undefined;
    const clear = () => {
      if (!previous) return;
      for (const e of previous.formulas) e.removeAttribute(attribute);
      if (highlight) {
        for (const range of previous.ranges) highlight.delete(range);
        if (!highlight.size && CSS.highlights.get(name) === highlight) CSS.highlights.delete(name);
      } else for (const e of layer.querySelectorAll(`.${name}`)) e.remove();
      previous = undefined;
    };
    return {
      clear,
      paint(slice: Slice) {
        clear();
        previous = slice;
        for (const e of slice.formulas) e.setAttribute(attribute, "");
        if (native) {
          highlight = CSS.highlights.get(name) ?? new Highlight();
          for (const range of slice.ranges) highlight.add(range);
          if (name === "nk-word") highlight.priority = 1;
          CSS.highlights.set(name, highlight);
        } else {
          if (!layer.parentNode) {
            root.classList.add("nk-root");
            root.append(layer);
          }
          const base = layer.getBoundingClientRect();
          const boxes = slice.ranges
            .flatMap((range) => [...range.getClientRects()])
            .map((r) => {
              const e = document.createElement("i");
              e.className = name;
              e.style.cssText = `left:${r.left - base.left}px;top:${r.top - base.top}px;width:${r.width}px;height:${r.height}px`;
              return e;
            });
          layer.append(...boxes);
        }
      },
    };
  }
  const sentence = brush("nk-sentence");
  const word = brush("nk-word");
  return {
    sentence,
    word,
    destroy() {
      sentence.clear();
      word.clear();
      if (layer.parentNode) {
        layer.remove();
        root.classList.remove("nk-root");
      }
    },
  };
}
