---
name: watermark-text
description: "Inspect and deterministically clean text provenance and writing signals with the local Watermark CLI. Covers hidden Unicode, C2PA A.7/A.8/A.9 text wrappers, VSRMark, Unicode Tag payloads, frontmatter/meta declarations, POV, stylometry, and safe phrase tightening. Use for authorized drafts and text you own; never claim statistical watermark removal or human authorship."
license: MIT
compatibility: Node 20+, npm install, no network or model calls.
metadata:
  author: watermark
  repository: https://github.com/kylosarc/watermark
---

# Watermark text cleanup

Use the repository CLI. Do not invent detections or claim that a file is clean.

```bash
npx tsx scripts/text-cli.ts <command> <file|->
```

## Workflow

1. **Inspect first.** Run `analyze` and read the JSON:
   - `hiddenUnicode`
   - `confusables`
   - `document`
   - `textProvenance`
   - `writing`
   - `stylometry`
2. **Gate if appropriate.** `check` exits 1 when configured findings are present:
   ```bash
   npx tsx scripts/text-cli.ts check draft.md \
     --fail-on hidden,provenance,confusables,text-provenance
   ```
3. **Strip only deterministic framing.** Work on a copy:
   ```bash
   npx tsx scripts/text-cli.ts text-provenance draft.md \
     --strip --out draft.clean.md --json
   npx tsx scripts/text-cli.ts clean-unicode draft.md \
     --preset strict --out draft.clean.md --json
   ```
   Preserve emoji/script glue and valid bidi by default. Do not use
   `--strip-context` unless the user explicitly wants an aggressive pass.
4. **Use the same criteria as the user.** If the user exported
   `watermark-style-criteria.json`, pass it to `style`/`analyze`:
   ```bash
   npx tsx scripts/text-cli.ts style draft.md --criteria watermark-style-criteria.json
   ```
   Do not compare scores produced under different criteria.
5. **Tighten only if requested.** `unslop` is a deterministic phrase/formatting
   pass; it is not a statistical watermark remover:
   ```bash
   npx tsx scripts/text-cli.ts unslop draft.md --out draft.tight.md --json
   ```
6. **Re-run `check` on the output** and report the actual paths and exit codes.

## Boundaries

- Local only. No model calls, uploads, or network requests.
- Text files only; binary/container files are refused.
- C2PA wrapper extraction verifies framing, not signatures or truth.
- Hidden Unicode and wrapper removal do not affect statistical token watermarks.
- Stylometry is a gauge, not an authorship test.
- Never overwrite the input without `--in-place`.
- Do not add facts, citations, or personal experience during a rewrite.

## Output

All analysis commands emit JSON with schema `watermark.text-cli/1.0`.
`--compact` removes indentation. Use exit code `1` as a finding signal, `2` as
an input/usage error, and `0` as success.
