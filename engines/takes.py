"""Keeps the take that was heard correctly, and lists chunks that still need one.

usage: takes.py <chunks.jsonl> <heard.jsonl> <take-dir> <wav-dir> > <remaining.jsonl>
Each chunk's audio in <take-dir> moves to <wav-dir> when the transcript matches by sound (homophones
count as equal, so tones are not checked here). Otherwise the
closest take so far is kept and the chunk is listed again.
"""

import difflib
import json
import pathlib
import re
import shutil
import sys

from pypinyin import Style, lazy_pinyin

chunks, heard, take, final = sys.argv[1:]
take_dir, final_dir = pathlib.Path(take), pathlib.Path(final)
final_dir.mkdir(parents=True, exist_ok=True)
scores_path = final_dir / "scores.json"
scores = json.loads(scores_path.read_text()) if scores_path.exists() else {}

DIGITS = str.maketrans("0123456789", "零一二三四五六七八九")


def sound(text: str) -> str:
    plain = re.sub(r"[\W_]", "", text).lower().translate(DIGITS)
    return " ".join(lazy_pinyin(plain, style=Style.NORMAL))


with open(heard, encoding="utf-8") as lines:
    transcripts = {r["id"]: r["text"] for r in map(json.loads, lines)}
with open(chunks, encoding="utf-8") as lines:
    for row in map(json.loads, lines):
        said, got = sound(row["say"]), sound(transcripts.get(row["id"], ""))
        score = difflib.SequenceMatcher(None, said, got, autojunk=False).ratio()
        if score > scores.get(row["id"], {}).get("score", -1):
            shutil.copyfile(
                take_dir / f"{row['id']}.wav", final_dir / f"{row['id']}.wav"
            )
            scores[row["id"]] = {
                "score": round(score, 4),
                "heard": transcripts.get(row["id"]),
            }
        if scores[row["id"]]["score"] < 1:
            print(json.dumps(row, ensure_ascii=False))
            print(
                f"{scores[row['id']]['score']}  {row['say']}\n    {scores[row['id']]['heard']}",
                file=sys.stderr,
            )
scores_path.write_text(json.dumps(scores, ensure_ascii=False, indent=1))
