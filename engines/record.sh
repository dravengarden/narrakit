#!/usr/bin/env bash
# Speaks <work>/<voice>/chunks.jsonl, listens back, retakes what was misheard, and aligns words.
# usage: record.sh <work> <voice> [seeds]
# NARRAKIT_ENGINES holds the tts and asr environments; voices/private/<voice>.{ref.wav,ref.txt}
# hold the frozen reference recording and its transcript. Run it again to resume.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
dir="$1/$2"
reference="$here/../voices/private/$2.ref"
engines="${NARRAKIT_ENGINES:?set NARRAKIT_ENGINES to the directory made by setup.sh}"
unset PYTHONPATH
# Compilation needs ldconfig, which NixOS does not have.
export TORCHDYNAMO_DISABLE=1

cp "$dir/chunks.jsonl" "$dir/todo.jsonl"
rm -rf "$dir/wav"
mkdir -p "$dir/wav"
for seed in ${3:-11 12 13 14 15 16}; do
  [ -s "$dir/todo.jsonl" ] || break
  take="$dir/take-$seed"
  "$engines/tts/bin/python" "$here/voxcpm/say.py" "$dir/todo.jsonl" "$take" --seed "$seed" \
    --voice "$reference.wav" --transcript "$(cat "$reference.txt")" >/dev/null
  "$engines/asr/bin/python" "$here/qwen-asr/hear.py" "$take" >"$take.jsonl"
  "$engines/asr/bin/python" "$here/takes.py" "$dir/todo.jsonl" "$take.jsonl" "$take" "$dir/wav" \
    >"$dir/next.jsonl" 2>"$dir/left.txt"
  mv "$dir/next.jsonl" "$dir/todo.jsonl"
  echo "seed $seed: $(wc -l <"$dir/todo.jsonl") chunks still misheard"
done
# Not all of these are wrong: the recognizer also makes mistakes. Listen before accepting.
cat "$dir/left.txt"
"$engines/asr/bin/python" "$here/qwen-align/align.py" "$dir/chunks.jsonl" "$dir/wav" \
  >"$dir/aligned.jsonl"
