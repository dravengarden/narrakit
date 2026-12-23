"""Speaks JSON lines with VoxCPM2.

usage: say.py <in.jsonl> <out-dir> --voice ref.wav --transcript "..." [--seed N]
Each line is {"id": ..., "text": ...}. Text may contain {chong2}{fang4} pinyin. Writes <id>.wav.
"""

import argparse
import json
import pathlib

import soundfile
import torch
from voxcpm import VoxCPM

parser = argparse.ArgumentParser()
parser.add_argument("source")
parser.add_argument("out", type=pathlib.Path)
parser.add_argument("--voice", required=True)
parser.add_argument("--transcript", required=True)
parser.add_argument("--seed", type=int, default=11)
args = parser.parse_args()

args.out.mkdir(parents=True, exist_ok=True)
model = VoxCPM.from_pretrained("openbmb/VoxCPM2", load_denoiser=False, optimize=False)
with open(args.source, encoding="utf-8") as lines:
    for row in map(json.loads, lines):
        target = args.out / f"{row['id']}.wav"
        if target.exists():
            continue
        torch.manual_seed(args.seed)
        # The kit already decided every reading, so the engine must not normalize again.
        wave = model.generate(
            text=row["text"],
            prompt_wav_path=args.voice,
            prompt_text=args.transcript,
            reference_wav_path=args.voice,
            normalize=False,
        )
        soundfile.write(target, wave, model.tts_model.sample_rate)
        print(
            json.dumps(
                {
                    "id": row["id"],
                    "ms": round(len(wave) / model.tts_model.sample_rate * 1000),
                }
            ),
            flush=True,
        )
