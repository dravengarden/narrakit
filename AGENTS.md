# narrakit

- Run everything inside `nix develop`. `just check` must pass before a commit.
- `packages/core` stays free of dependencies, DOM, Node APIs, and anything only one host needs.
- Knowledge of LiveView, Garden, books, or posts belongs in a host adapter, not here.
- Offsets are half-open UTF-16 ranges. Times are integer milliseconds.
- Uncertain input is reported as unresolved or degraded. Never guess a reading or a highlight.
- Never commit audio, model weights, voice recordings, or text taken from books: this repository
  may become public. Benchmark sentences are written for the benchmark.
