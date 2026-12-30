# narrakit

Narration that knows what is on the screen: one bundle drives read-along highlighting on the web
and captions in video. Download [@narrakit/web 0.1.0](https://github.com/dravengarden/narrakit/releases/tag/web-v0.1.0) from GitHub Releases.

The text a reader **sees**, the text a voice **says**, and the text an engine **receives** are kept
apart and joined by a map, so `O(n)` can be spoken as "O n" and still light up as `O(n)`.

| Path | Purpose |
| :--- | :--- |
| `packages/core` | Bundle schema, timeline, seeking, voice switching. No dependencies |
| `packages/dom` | Reads a page's blocks, finds them again, and draws the current place |
| `packages/author` | Decides readings, checks them, and turns engine output into a bundle |
| `packages/cli` | `narrakit draft`, `chunks`, `bundle` |
| `engines` | Speech, recognition, and alignment workers. Separate Python processes |
| `bench` | Reviewed test sentences and accuracy measurements |

Readings are decided in this order: a person's correction, the lexicon, rules, then a language
model that may only mark places, never rewrite a sentence. Whatever is still undecided stops the
build instead of reaching the voice.

## Narrating a page

```sh
nix develop
engines/setup.sh <dir>; export NARRAKIT_ENGINES=<dir>        # once; needs an NVIDIA GPU
cli="bun packages/cli/src/main.ts"
$cli draft page.html .article out/work lexicon.json          # blocks.json and proof.txt
# write script.json: { "readings": [answers to proof.txt], "beats": { block id: [{targets, say}] } }
$cli chunks out/work script.json lexicon.json voices/private/d.json
engines/record.sh out/work d                                 # speak, listen back, retake, align
$cli bundle out/work voices/private/d.json out/work/d/final  # final.m4a and final.json
```

Each voice reads the same script, so another voice repeats only the last three steps, and a player
can switch voices inside a sentence. To highlight a rendered page, replace the HTML draft
step with `$cli blocks list.json out/work lexicon.json` and pass the page's contract functions
to the browser player. HTML drafts still produce audio but have no versioned page binding.

```ts
import { follow } from "@narrakit/web";
const follower = follow(article, bundle, { locate, announce, onSeek: (ms) => player.seek(ms) });
follower.update(audio.currentTime * 1000); // once per frame while playing
```

`scripts/pack-web.sh <version>` builds `@narrakit/web`, one file without dependencies and its stylesheet. See the
[player guide](packages/dom/README.md) for the required block contract and clock options.

## Development

```sh
just check                              # required before every commit
bun bench/rules.ts --list               # rule accuracy
bun bench/proof.ts prompt out/proof.txt # model proofreading benchmark
```

## License

MIT, see [LICENSE](LICENSE). It covers the code in this repository. Speech, recognition, and
alignment models are downloaded separately and keep their own licenses.
