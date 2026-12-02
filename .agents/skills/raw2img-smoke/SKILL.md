---
name: raw2img-smoke
description: Verify dsh-raw2img against a real camera RAW after changing the decoder, plugin manifest, or display metadata.
---

# Smoke-test dsh-raw2img with a real RAW

Run after any change to `src/core/`, `src/tool.js`, `cordis.patch.yml`, or `locale/`.

1. `npm run check` — typecheck, coverage, and gates must pass.
2. `npm run smoke -- "<raw path>"` — prints JSON with `source`, source dimensions, output dimensions, and bytes; open the PNG it writes. Expect `source: "embedded"` for CR2/NEF/ARW/DNG and a `RAW_NO_PREVIEW` refusal for CR3 or RAF without `externalCommand`.
3. If the file has no preview, configure `externalCommand` (a dcraw-compatible executable) and repeat; expect `source: "external"` and a PPM-derived image.
4. Install or reinstall the bundle, start a new session, and ask the model to call `raw_to_png` on the same file. Confirm the tool result carries an image and that the generic card appears.
5. Report exactly which steps ran, the JSON, and anything unverified (real-RAW coverage, rendered UI).

Never commit the RAW file or the generated PNG.
