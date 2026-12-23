export interface Pcm {
  readonly rate: number;
  readonly samples: Int16Array;
}

export function readWav(bytes: Uint8Array): Pcm {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let rate = 0;
  for (let at = 12; at + 8 <= view.byteLength; ) {
    const id = String.fromCharCode(...bytes.subarray(at, at + 4));
    const size = view.getUint32(at + 4, true);
    if (id === "fmt ") {
      const mono16 = view.getUint16(at + 10, true) === 1 && view.getUint16(at + 22, true) === 16;
      if (view.getUint16(at + 8, true) !== 1 || !mono16) throw new Error("need mono 16-bit PCM");
      rate = view.getUint32(at + 12, true);
    }
    if (id === "data")
      return { rate, samples: new Int16Array(bytes.slice(at + 8, at + 8 + size).buffer) };
    at += 8 + size + (size % 2);
  }
  throw new Error("no audio data");
}

export function writeWav({ rate, samples }: Pcm): Uint8Array {
  const out = new Uint8Array(44 + samples.byteLength);
  const view = new DataView(out.buffer);
  const tag = (at: number, s: string) => out.set(new TextEncoder().encode(s), at);
  tag(0, "RIFF");
  view.setUint32(4, 36 + samples.byteLength, true);
  tag(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  tag(36, "data");
  view.setUint32(40, samples.byteLength, true);
  out.set(new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength), 44);
  return out;
}

/** Removes silence at both ends, keeping 60 ms, so pauses come from the script alone. */
export function trim({ rate, samples }: Pcm): { from: number; to: number } {
  const frame = Math.round(rate / 100);
  const levels: number[] = [];
  for (let at = 0; at < samples.length; at += frame) {
    let sum = 0;
    const part = samples.subarray(at, at + frame);
    for (const s of part) sum += s * s;
    levels.push(Math.sqrt(sum / part.length));
  }
  const floor = Math.max(...levels) * 0.01;
  const first = levels.findIndex((l) => l > floor);
  if (first < 0) return { from: 0, to: samples.length };
  const last = levels.findLastIndex((l) => l > floor);
  return {
    from: Math.max(0, (first - 6) * frame),
    to: Math.min(samples.length, (last + 7) * frame),
  };
}
