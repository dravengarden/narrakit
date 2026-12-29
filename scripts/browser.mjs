// Exercise the release archive, offline, with both browsers from the development shell.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { gzipSync } from "node:zlib";

const { chromium, webkit } = await import(`${process.env.PLAYWRIGHT_DRIVER}/index.mjs`);
const unpack = (file) =>
  execFileSync("tar", ["-xOzf", "dist/narrakit-web-0.1.0.tgz", `package/${file}`], {
    encoding: "utf8",
  });
const js = unpack("index.js");
const css = unpack("narrakit.css");
console.log(`gzip: JS ${gzipSync(js).length} B, CSS ${gzipSync(css).length} B`);
assert(gzipSync(js).length < 7500 && gzipSync(css).length < 1500, "player size budget");
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({ reducedMotion: "reduce" });
    const requests = [];
    page.on("request", (r) => requests.push(r.url()));
    await page.setContent(
      "<style>body{margin:0}main{height:300px;overflow:auto}p{line-height:32px;margin:0}</style><main><article></article></main>",
    );
    await page.addStyleTag({ content: css });
    await page.evaluate(async (code) => {
      const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
      window.player = await import(url);
      URL.revokeObjectURL(url);
      const units = Array.from({ length: 2000 }, (_, i) => ({
        block: `p${i}`,
        kind: "prose",
        offset: 0,
        text: "Fold paper.",
        startMs: i * 1000,
        endMs: i * 1000 + 1000,
        words: [
          { startMs: i * 1000, show: [0, 4] },
          { startMs: i * 1000 + 500, show: [5, 10] },
        ],
      }));
      window.bundle = { contract: 4, units, audio: { durationMs: 2000000 } };
      document.querySelector("article").innerHTML = units
        .map((u) => `<p data-kind="prose" data-block="${u.block}">${u.text}</p>`)
        .join("");
      document.body.getBoundingClientRect();
    }, js);
    const result = await page.evaluate(async () => {
      const { bundle, player } = window;
      const container = document.querySelector("main");
      const root = document.querySelector("article");
      const check = (condition, msg) => {
        if (!condition) throw new Error(msg);
      };
      let calls = 0;
      let reads = 0;
      let last;
      const lookup = {
        container,
        locate(root, id, key = "block") {
          calls++;
          const block = root.querySelector(`[data-block="${id}"]`);
          if (!block) return [];
          return key === "block" || block.closest("[data-changed]")
            ? [block]
            : [...block.querySelectorAll(`[data-target="${key}"]`)];
        },
        announce(_, place) {
          last = place;
        },
      };
      for (const proto of [Element.prototype, Range.prototype]) {
        for (const name of ["getBoundingClientRect", "getClientRects"]) {
          const original = proto[name];
          proto[name] = function (...args) {
            reads++;
            return original.apply(this, args);
          };
        }
      }
      const longTasks = [];
      const observer = PerformanceObserver.supportedEntryTypes.includes("longtask")
        ? new PerformanceObserver((list) =>
            longTasks.push(...list.getEntries().map((e) => e.duration)),
          )
        : null;
      observer?.observe({ type: "longtask" });
      const start = performance.now();
      const reader = player.bind(root, bundle, lookup);
      reader.update(0);
      // Include the synchronous style/layout cost of committing the first highlight.
      root.getBoundingClientRect();
      const startup = performance.now() - start;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      observer?.disconnect();
      check(!longTasks.length, "long task on startup");
      check(calls === 1 && last.block === "p0", "lazy first binding");
      const before = reads;
      for (let i = 0; i < 500; i++) reader.update(i);
      const layoutReadsFor500Ticks = reads - before;
      check(layoutReadsFor500Ticks === 0 && calls === 1, "no repeated clock layout");
      reader.update(550);
      const native = !!CSS.highlights && typeof Highlight === "function";
      const word = () =>
        native ? [...CSS.highlights.get("nk-word")].join("") : root.querySelector(".nk-word");
      check(native ? word() === "paper" : word(), "second word");
      reader.update(990, 1);
      reader.update(990);
      await new Promise((r) => setTimeout(r, 60));
      check(last.block === "p0", "pause cancels interpolation");
      reader.update(990, 1);
      await new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))),
      );
      check(last.block === "p1", "sparse external clock");
      const priorHidden = calls;
      Object.defineProperty(document, "hidden", { configurable: true, value: true });
      document.dispatchEvent(new Event("visibilitychange"));
      reader.update(2200, 1);
      await new Promise((r) => requestAnimationFrame(r));
      check(calls === priorHidden, "hidden");
      Reflect.deleteProperty(document, "hidden");
      document.dispatchEvent(new Event("visibilitychange"));
      check(last.block === "p2", "resume at latest sample");
      container.dispatchEvent(new Event("wheel"));
      reader.update(1500000);
      check(!reader.following && container.scrollTop === 0, "manual scroll");
      reader.resumeFollowing();
      check(container.scrollTop > 0 && reader.following, "resume");
      const finger = (type, count) =>
        window.dispatchEvent(Object.assign(new Event(type), { touches: { length: count } }));
      finger("touchstart", 1);
      const top = container.scrollTop;
      reader.update(2000);
      reader.rebind();
      check(container.scrollTop === top, "finger down");
      finger("touchend", 0);
      reader.resumeFollowing();
      check(container.scrollTop < top, "finger released");
      reader.update(2000000);
      check(last === null, "end");
      reader.destroy();

      container.style.height = "auto";
      container.style.overflow = "visible";
      const pageReader = player.bind(root, bundle, { ...lookup, container: window });
      pageReader.update(1500000);
      check(window.scrollY > 0, "window viewport");
      await new Promise((r) => requestAnimationFrame(r));
      check(pageReader.following, "own scroll stays attached");
      window.scrollTo(0, 0);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      check(!pageReader.following, "external scroll");
      pageReader.destroy();
      const fixture = document.createElement("article");
      fixture.innerHTML =
        '<p data-kind="prose" data-block="a">A<button data-chrome>skip</button><span data-formula>math</span>B</p><div data-kind="component" data-block="b"><svg><g data-target="node:A"></g></svg></div>';
      root.replaceWith(fixture);
      const data = {
        contract: 4,
        audio: { durationMs: 4000 },
        units: [
          {
            block: "a",
            text: "A\uFFFCB",
            kind: "prose",
            offset: 0,
            startMs: 0,
            words: [{ startMs: 0, show: [1, 2] }],
          },
          {
            block: "b",
            kind: "component",
            startMs: 1000,
            beats: [{ startMs: 1000, targets: ["node:A"], say: "Fold.", words: [] }],
          },
          { block: "gone", kind: "image", startMs: 2000, beats: [] },
        ],
      };
      for (const overlay of [false, true]) {
        let seek;
        const f = player.bind(fixture, data, {
          ...lookup,
          overlay,
          onSeek: (ms) => {
            seek = ms;
          },
        });
        const height = fixture.offsetHeight;
        const text = fixture.textContent;
        f.update(0);
        check(fixture.querySelector("[data-formula][data-nk-word]"), "formula attribute");
        check(
          text === fixture.textContent &&
            height === fixture.offsetHeight &&
            !fixture.querySelector("[data-chrome] [data-nk-lit]"),
          "no layout or text changes",
        );
        if (native && !overlay)
          check([...CSS.highlights.get("nk-sentence")].join("") === "AB", "excluded text");
        else check(fixture.querySelectorAll(".nk-sentence").length === 2, "overlay ranges");
        f.update(1100);
        check(fixture.querySelector("g[data-nk-lit]") && last.target === "node:A", "part");
        fixture.querySelector("g").dispatchEvent(new MouseEvent("click", { bubbles: true }));
        check(seek === 1000, "tap");
        fixture.querySelector("svg").innerHTML = '<g data-target="node:A"></g>';
        f.rebind();
        check(fixture.querySelector("g[data-nk-lit]"), "redraw");
        const copy = fixture.cloneNode(true);
        copy.querySelectorAll("[data-nk-active],[data-nk-lit],.nk-layer").forEach((e) => {
          if (e.classList.contains("nk-layer")) e.remove();
          e.removeAttribute("data-nk-active");
          e.removeAttribute("data-nk-lit");
        });
        copy.setAttribute("data-changed", "");
        fixture.replaceWith(copy);
        f.rebind(copy);
        check(
          copy.querySelector('[data-nk-active="block"]') && !copy.querySelector("[data-nk-lit]"),
          "changed block",
        );
        f.update(2100);
        check(!copy.querySelector("[data-nk-active]"), "stale");
        f.destroy();
        copy.replaceWith(fixture);
      }
      const prior = calls;
      const unknown = player.bind(fixture, { ...data, contract: 99 }, lookup);
      unknown.update(0);
      unknown.destroy();
      check(prior === calls, "unknown contract");
      return {
        startupMs: Math.round(startup * 100) / 100,
        native,
        layoutReadsFor500Ticks,
        longTasks: observer ? longTasks.length : "unsupported",
      };
    });
    console.log(engine.name(), browser.version(), result);
    assert(
      result.startupMs < 50,
      "binding and first paint must take less than 50 ms for 2000 units",
    );
    assert.deepEqual(
      requests.filter((url) => !url.startsWith("blob:")),
      [],
    );
  } finally {
    await browser.close();
  }
}
