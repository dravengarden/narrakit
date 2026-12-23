const DIGITS = "零一二三四五六七八九";

/** "2023" -> 二零二三 */
export function digitsZh(value: string): string {
  return value.replace(/\d/g, (d) => DIGITS[Number(d)] ?? d);
}

function below10000(n: number): string {
  let out = "";
  let gap = false;
  for (const [unit, name] of [
    [1000, "千"],
    [100, "百"],
    [10, "十"],
    [1, ""],
  ] as const) {
    const d = Math.floor(n / unit) % 10;
    if (d === 0) {
      gap = out !== "";
      continue;
    }
    out += (gap ? "零" : "") + DIGITS[d] + name;
    gap = false;
  }
  return out;
}

/** Cardinal reading of a decimal string, with optional thousands separators. */
export function numberZh(value: string): string {
  const [whole = "0", fraction] = value.replaceAll(",", "").split(".");
  if (whole.length > 16) return digitsZh(value.replaceAll(",", "").replace(".", "点"));
  const groups: number[] = [];
  for (let end = whole.length; end > 0; end -= 4)
    groups.unshift(Number(whole.slice(Math.max(0, end - 4), end)));
  let out = "";
  let gap = false;
  for (const [i, g] of groups.entries()) {
    if (g === 0) {
      gap = out !== "";
      continue;
    }
    if (out && (gap || g < 1000)) out += "零";
    out += below10000(g) + ["", "万", "亿", "万亿"][groups.length - 1 - i];
    gap = false;
  }
  out = (out || "零").replace(/^一十/, "十");
  return fraction ? `${out}点${digitsZh(fraction)}` : out;
}
