# Text CLI for agents and scripts

`scripts/text-cli.ts` is a deterministic, local, JSON-first interface to the
same text analysis used in the browser. It does not call a model, upload text,
or fetch anything.

```bash
npx tsx scripts/text-cli.ts --help
# or, without the npm script banner:
npm run --silent text -- --help
```

Requirements: Node 20+ and `npm install` (the CLI uses the development-only
`tsx` runner).

## Commands

| Command | Purpose |
|---|---|
| `analyze` | Full report: text metrics, hidden Unicode, confusables, document provenance, writing analysis, stylometry |
| `check` | Exit 1 when configured findings are present; good for CI and pre-commit |
| `clean-unicode` | Apply the deterministic Unicode cleaner and print or write the result |
| `unslop` | Apply the deterministic phrase/formatting replacements |
| `style` | MATTR, burstiness, weighted markers and confidence tier only; accepts exported criteria |
| `doc` | Markdown frontmatter and HTML meta provenance only |
| `text-provenance` | C2PA A.7/A.8/A.9 wrappers, VSRMark and Unicode Tag payloads |

Text input only. Binary/container files are refused; use the browser tools for
images, PDFs and Office documents.

## Examples

```bash
# Inspect a draft
npx tsx scripts/text-cli.ts analyze draft.md | jq '.stylometry'

# Use criteria exported from Settings → AI Assessment Criteria
npx tsx scripts/text-cli.ts style draft.md \
  --criteria watermark-style-criteria.json
# The exported file contains schema watermark.style-criteria/1.0 and the
# full criteria object, including built-in marker overrides and custom terms.

# Gate a repository or writing folder
npx tsx scripts/text-cli.ts check draft.md --fail-on hidden,provenance,confusables,text-provenance
npx tsx scripts/text-cli.ts check draft.md --fail-on hidden,style --style-threshold 0.75

# Clean a copy without overwriting the original
npx tsx scripts/text-cli.ts clean-unicode draft.md \
  --preset strict --out draft.clean.md --json
npx tsx scripts/text-cli.ts clean-unicode draft.md \
  --preset maximum --enable variation-selector --out draft.max.md

# Inspect and strip deterministic text provenance wrappers
npx tsx scripts/text-cli.ts text-provenance draft.md
npx tsx scripts/text-cli.ts text-provenance draft.md --strip --out draft.clean.md --json

# Tighten a copy (deterministic phrase replacements only)
npx tsx scripts/text-cli.ts unslop draft.md --out draft.tight.md --json --show-patterns

# Read from stdin
cat draft.md | npx tsx scripts/text-cli.ts style -
```

`clean-unicode --json` without `--out` returns the cleaned text inside the JSON
`output.text` field. With `--out`, the JSON stays clean on stdout and the text
is written to the file. Supplying the same path as the input is refused unless
`--in-place` is explicit.

## JSON shape

Every command includes:

```json
{
  "schema": "watermark.text-cli/1.0",
  "tool": "watermark",
  "command": "analyze",
  "generatedAt": "2026-12-05T...",
  "localOnly": true,
  "input": { "name": "draft.md", "bytes": 1234 }
}
```

`analyze` adds:

- `text` — characters, words, sentences, paragraphs, lines, style score/signals
- `hiddenUnicode` — findings, occurrences, normalization
- `confusables` — mixed-script/fullwidth hits with Latin skeletons
- `document` — frontmatter/meta/marker findings
- `writing` — POV, tics, constructions, concept proximity, clichés, figurative hits
- `stylometry` — MATTR, burstiness CV, weighted markers, score and confidence
- `textProvenance` — C2PA A.7/A.8/A.9 framing, VSRMark frames, Unicode Tag payloads

`--compact` removes JSON indentation.

## Exit codes

| Code | Meaning |
|---:|---|
| `0` | Success / no configured findings |
| `1` | `check` found a configured issue |
| `2` | Bad input, unsupported binary file, or invalid option |

## Agent recipe

1. `check --fail-on hidden,provenance,confusables` to see whether anything is
   worth acting on.
2. `analyze --pov <choice>` for the full evidence.
3. `text-provenance --strip --out <copy>` for recognized C2PA/VSRMark/Tag wrappers.
4. `clean-unicode --preset strict --out <copy>` for remaining character carriers.
5. `unslop --out <copy>` only if the writer wants phrase-level tightening.
6. Re-run `check` on the output.

The provenance stripper removes framing, not signatures or claims. It does not
verify a C2PA signature, and it does not remove statistical token watermarks.

Style criteria are user-defined. A score is a function of the enabled criteria,
weights and thresholds; compare scores only under the same exported settings.

Keep the original. The CLI never silently overwrites it, and its findings are
revision prompts, not proof of authorship or watermark removal.
