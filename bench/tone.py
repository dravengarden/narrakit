"""Can a wrong polyphone be heard automatically? Experiment, not part of the pipeline.

usage: tone.py <out-dir>. Needs zh.jsonl, say2.jsonl, and wav/ and wav2/ holding
<id>.{raw,read,wrong}.wav spoken with two different seeds. The word is cut out with the aligner and
compared, by timbre and pitch, with a right and a deliberately wrong reading from the first seed.
"""

import json, re, sys, numpy as np, librosa, torch
from qwen_asr import Qwen3ForcedAligner

N = sys.argv[1].rstrip("/") + "/"
al = Qwen3ForcedAligner.from_pretrained(
    "Qwen/Qwen3-ForcedAligner-0.6B", dtype=torch.bfloat16, device_map="cuda:0"
)
rows = {r["id"].zfill(3): r for r in map(json.loads, open(N + "zh.jsonl"))}
ids = sorted({json.loads(l)["id"][:3] for l in open(N + "say2.jsonl")})


def track(w, L=1024):
    fr = librosa.util.frame(np.pad(w, L // 2), frame_length=L, hop_length=160).T
    e = (fr**2).mean(1)
    h = np.hanning(L)
    n = np.fft.irfft(abs(np.fft.rfft(h, 4 * L)) ** 2)[:L]
    out = np.full(len(fr), np.nan)
    for j, x in enumerate(fr):
        if e[j] < np.percentile(e, 30):
            continue
        a = np.fft.irfft(abs(np.fft.rfft((x - x.mean()) * h, 4 * L)) ** 2)[:L]
        r = (a / a[0] / (n / n[0]))[32:260]
        pk = [i for i in range(1, len(r) - 1) if r[i] > r[i - 1] and r[i] >= r[i + 1]]
        if pk and (m := max(r[i] for i in pk)) > 0.5:
            out[j] = 16000 / (32 + next(i for i in pk if r[i] > 0.88 * m))
    return out


def feat(path, r):
    w, sr = librosa.load(path, sr=16000)
    s = next(x for x in r["spans"] if "pinyin" in x)
    pre = r["show"][: s["show"][0]]
    norm = lambda t: len(re.sub(r"[\W_]", "", t))
    a, b = norm(pre), norm(pre) + norm(s["say"])
    it = al.align(audio=(w.astype(np.float32), sr), text=r["show"], language="Chinese")[
        0
    ]
    c = 0
    t0 = t1 = None
    for x in it:
        n = norm(x.text)
        if c + n > a and t0 is None:
            t0 = x.start_time
        if c < b:
            t1 = x.end_time
        c += n
    f0 = track(w)
    l = np.log2(f0)
    med = np.nanmedian(l)
    sd = np.nanstd(l)
    l = np.where(np.isnan(l), np.nan, (l - med) / sd)
    i = np.arange(len(l))
    ok = ~np.isnan(l)
    l = np.interp(i, i[ok], l[ok])
    m = librosa.feature.mfcc(y=w, sr=sr, n_mfcc=13, n_fft=400, hop_length=160)[1:]
    m = (m - m.mean(1, keepdims=True)) / m.std(1, keepdims=True)
    k0, k1 = max(0, int(t0 * 100) - 2), int(t1 * 100) + 3
    n = min(m.shape[1], len(l))
    return np.vstack(
        [
            m / np.sqrt(12),
            2 * l[None, : m.shape[1]]
            if len(l) >= m.shape[1]
            else 2 * np.pad(l, (0, m.shape[1] - len(l)), mode="edge")[None],
        ]
    )[:, k0:k1]


def d(a, b):
    D, p = librosa.sequence.dtw(a, b, metric="euclidean")
    return D[-1, -1] / len(p)


ok = [0, 0]
raw = []
for i in ids:
    r = rows[i]
    F = {k: feat(f"{N}wav/{i}.{k}.wav", r) for k in ("read", "wrong", "raw")}
    for j, k in enumerate(("read", "wrong")):
        t = feat(f"{N}wav2/{i}.{k}.wav", r)
        g = d(t, F["read"]) < d(t, F["wrong"])
        ok[j] += g == (k == "read")
    x, y = d(F["raw"], F["read"]), d(F["raw"], F["wrong"])
    raw.append((y - x, r["show"], [s.get("pinyin") for s in r["spans"]]))
print(
    "held-out: right readings recognised",
    ok[0],
    "wrong readings caught",
    ok[1],
    "of",
    len(ids),
)
print("raw text judged misread:", sum(m < 0 for m, _, _ in raw))
for m, t, p in sorted(raw):
    print(f"{m:+.3f} {t} {p}")
