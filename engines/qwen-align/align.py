"""Finds when each word is spoken: align.py <chunks.jsonl> <wav-dir> prints {"id", "tokens"}."""

import json
import pathlib
import re
import sys

import torch
from qwen_asr import Qwen3ForcedAligner

model = Qwen3ForcedAligner.from_pretrained(
    "Qwen/Qwen3-ForcedAligner-0.6B", dtype=torch.bfloat16, device_map="cuda:0"
)
with open(sys.argv[1], encoding="utf-8") as lines:
    for row in map(json.loads, lines):
        audio = pathlib.Path(sys.argv[2]) / f"{row['id']}.wav"
        # The aligner drops punctuation without leaving a space, joining "Linux。mac" into one word.
        text = re.sub(r"[^\w\s]+", " ", row["say"])
        items = model.align(audio=str(audio), text=text, language="Chinese")[0]
        tokens = [
            {"text": i.text, "startMs": i.start_time * 1000, "endMs": i.end_time * 1000}
            for i in items
        ]
        print(
            json.dumps({"id": row["id"], "tokens": tokens}, ensure_ascii=False),
            flush=True,
        )
