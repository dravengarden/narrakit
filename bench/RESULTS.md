# Results, 2026-12-23

180 Chinese sentences written for this benchmark, one designed voice, VoxCPM2, one seed. The
reviewed readings in `zh.txt` and the judgements below were made by one author from transcripts,
not by human listening.

| Question | Result |
| :--- | :--- |
| Rules alone | 93 readings right, 52 left open, 35 not noticed (mostly polyphones) |
| Language-model proofreading (Claude Opus, blind) | 138 identical to the reviewed reading, 33 worded differently, 4 sent to review, 5 polyphones not marked |
| Raw text spoken by VoxCPM2 | About 40 of 180 transcripts lose or change the meaning |
| Reviewed readings spoken by VoxCPM2 | About 11 of 180, mostly English words such as `hot path`, `cache miss`, `foo` |
| Hearing a wrong polyphone (`tone.py`, 27 sentences) | 22 of 27 wrong readings caught, 25 of 27 right ones recognised |
| Polyphones misread from raw text, per `tone.py` | At most 5 of 27, three of them too close to call |

Some of the remaining transcript differences are recognition errors, not speech errors. The 33
differently worded answers are mostly acceptable ("大 O n" for "O n"); `QUIC` spelled letter by
letter is not, and belongs in the lexicon.

- Symbols, numbers, commands, and formulas are the main risk. Polyphones are a smaller one.
- Speech recognition misses wrong tones, because it writes the expected character anyway.
- A voice description does not reliably set the speaker: two "male" prompts gave voices pitched
  around 220 Hz. Measure a designed voice before freezing it.

The Gemini proofreading run did not start (provider configuration error), so models are not
compared yet.
