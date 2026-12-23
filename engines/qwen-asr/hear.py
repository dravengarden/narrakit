"""Transcribes every wav in a directory with Qwen3-ASR and prints {"id", "text"} JSON lines."""

import json
import pathlib
import sys

import torch
from qwen_asr import Qwen3ASRModel

model = Qwen3ASRModel.from_pretrained(
    "Qwen/Qwen3-ASR-1.7B", dtype=torch.bfloat16, device_map="cuda:0", max_new_tokens=512
)
for path in sorted(pathlib.Path(sys.argv[1]).glob("*.wav")):
    text = model.transcribe(audio=str(path), language="Chinese")[0].text
    print(json.dumps({"id": path.stem, "text": text}, ensure_ascii=False), flush=True)
