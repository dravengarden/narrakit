#!/usr/bin/env bash
# Creates the two Python environments the engines need (NVIDIA GPU, about 28 GB with weights).
# usage: engines/setup.sh <directory>; then export NARRAKIT_ENGINES=<directory>
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
target="${1:?usage: setup.sh <directory>}"
unset PYTHONPATH
mkdir -p "$target"
for name in tts asr; do
  uv venv --python 3.12 "$target/$name"
  uv pip install --python "$target/$name/bin/python" -r "$here/requirements-$name.txt"
done
