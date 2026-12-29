# Narrating a block list

Run from the repository root inside the development shell.

```sh
cli="bun packages/cli/src/main.ts"
$cli blocks list.json work lexicon.json
$cli chunks work answers.json lexicon.json voices.json
```

The input is `{contract: 4, lang, blocks}` as defined by `BlockList` in the author package.
Use a Chinese or English language tag. The older HTML `draft` command still uses Chinese.
For `chunks` and `bundle`, supply one voice recipe or a JSON object mapping language tags to
recipes. Lookup tries the document tag first, then its primary language. Use an empty array
for an empty lexicon.

Read `work/author.json` for source lines, TeX, target labels and component drafts.
`proof.txt` covers prose (a Chinese proof prompt or English sentence records).
An example answers file follows.

```json
{
  "readings": [],
  "formulas": {"p:4": "x squared"},
  "beats": {
    "listing": [{"targets": ["line:1-3"], "say": "The loop stops at the first match."}],
    "chart": [{"targets": ["node:A"], "say": "Start here."}]
  }
}
```

- Inline math occupies one U+FFFC. Key its reviewed reading by block id and UTF-16
  offset in the block. Simple Big O expressions have rules. Supply a spoken beat for
  other display math. Never put TeX in a reading.
- Write short beats for listings and tables. Describe the intent or conclusion.
  Use `block`, inclusive code lines, or one-based `row:1`, `col:1`, `cell:1,1`.
  Row numbering assumes one header row, so use whole-block cues for tables with
  other header layouts. Components accept their declared keys.
- Images default to their description. Components default to `spoken` or, when absent,
  their text. An empty `spoken` requires silence. An empty beat array skips a block.

For a source edit, pass the previous `script.json` after the lexicon in `blocks`.
Only changed sources appear in the author file and proof. Keep answers for unchanged
ids, remove stale answers and combine with new decisions before `chunks`. Omit the
previous script when changing editorial rules or the lexicon. The script and engine
manifest always cover the entire document. Reuse the same work directory and voice
so the engine can reuse existing takes by chunk key. Script sources include silent
ids. Bundles carry the contract number, document language and original block ids.
