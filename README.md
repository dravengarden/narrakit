# narrakit

Narration that knows what is on the screen: one bundle drives read-along highlighting on the web
and captions in video. Early development; nothing is published.

The text a reader **sees**, the text a voice **says**, and the text an engine **receives** are kept
apart and joined by a map, so `O(n)` can be spoken as "O n" and still light up as `O(n)`.

| Path | Purpose |
| :--- | :--- |
| `packages/core` | Bundle schema, timeline, seeking. Runs in the browser; no dependencies |
| `packages/author` | Decides readings, checks them, maps aligned words back to the text. Build time only |
| `engines` | Speech, recognition, and alignment workers. Separate Python processes |
| `bench` | Reviewed test sentences and accuracy measurements |

Readings are decided in this order: a person's correction, the lexicon, rules, then a language
model that may only mark places, never rewrite a sentence. Whatever is still undecided goes to
review instead of to the voice.

```sh
nix develop
just check                              # required before every commit
bun bench/rules.ts --list               # rule accuracy
bun bench/proof.ts prompt out/proof.txt # model proofreading benchmark
```
