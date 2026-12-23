import { expect, test } from "bun:test";
import { parseHTML } from "linkedom";
import { readBlocks, targetElements } from "./index.ts";

const read = (html: string) =>
  readBlocks(parseHTML(`<main>${html}</main>`).document.querySelector("main")!);

test("nested lists, buttons and added labels do not leak into the text", () => {
  const blocks = read(`
    <h2><span class="sn">13.1</span>  分工</h2>
    <ul><li>外层 <code>a</code><ul><li>内层</li></ul></li></ul>
    <div class="code"><button>复制</button><pre><code><span class="line">x</span>\n<span class="line"></span>\n<span class="line">y</span></code></pre></div>`);
  expect(blocks.map((b) => [b.kind, b.text])).toEqual([
    ["prose", "13.1 分工"],
    ["prose", "外层 a"],
    ["prose", "内层"],
    ["code", "x\n\ny"],
  ]);
  expect(targetElements(blocks[3]!, "line:1-3").length).toBe(3);
  expect(targetElements(blocks[3]!, "line:3-4")).toEqual([]);
});

test("each character knows the text node it came from", () => {
  const [block] = read("<p>用 <code>bwrap</code>\n  隔离</p>");
  expect(block!.text).toBe("用 bwrap 隔离");
  const at = block!.text.indexOf("隔");
  const [node, offset] = block!.origin[at]!;
  expect(node.data[offset]).toBe("隔");
  expect(block!.origin.length).toBe(block!.text.length);
});

test("ids survive moving a block, and repeated blocks stay distinct", () => {
  const a = read("<p>一</p><p>二</p>");
  const b = read("<p>新</p><p>二</p><p>一</p><p>一</p>");
  expect(b[1]!.id).toBe(a[1]!.id);
  expect(b[2]!.id).toBe(a[0]!.id);
  expect(b[3]!.id).toBe(`${a[0]!.id}.2`);
});

test("tables and diagrams expose their parts", () => {
  const [table, diagram] = read(`
    <table><thead><tr><th>机制</th><th>限制</th></tr></thead><tbody><tr><td>权限</td><td>漏报</td></tr></tbody></table>
    <figure><svg><path class="edge" data-from="A" data-to="B"/><path class="edge" data-from="A" data-to="B"/><g class="node" data-id="A" data-label="甲"></g></svg></figure>`);
  expect(table!.text).toBe("机制\t限制\n权限\t漏报");
  expect(targetElements(table!, "row:1").length).toBe(2);
  expect(targetElements(table!, "col:2").length).toBe(2);
  expect([...diagram!.targets.keys()]).toEqual(["node:A", "edge:A>B", "edge:A>B#2"]);
});
