# Agent Note: Embedded JPEG previews before demosaicing

Status: implemented

## Problem

The bundle must return a PNG the model can inspect, on Windows, inside DSH's Electron-hosted Node process. A demosaicing dependency (LibRaw binding, sharp with libraw, bundled dcraw) brings native-ABI risk, install-time scripts, and tens of megabytes. Full-resolution demosaicing is also wasted work: the attachment store normalizes images to 2048 px, and the model cannot use more.

## Decision

Read the camera's embedded JPEG preview, correct EXIF orientation, downscale by area averaging, encode 8-bit PNG, and commit it through the attachment store. Offer demosaicing only through a configured dcraw-compatible subprocess that writes PPM to stdout. Never link a native decoder into the Harness process.

The preview search prefers TIFF/EXIF IFD tags (`JPEGInterchangeFormat` and JPEG-compressed strips) and falls back to a structural JPEG scan, so RAF and accidental tag gaps still work. The scan accepts only baseline, extended, and progressive Huffman frames: CR2 stores sensor data as a lossless SOF3 JPEG whose dimensions would otherwise outrank the real preview, and `jpeg-js` cannot decode it.

## Verification

- `tests/core/jpeg.spec.ts` pins SOF3 rejection and preview preference over a larger lossless frame.
- `tests/core/decode.spec.ts` pins preview discovery, orientation, downscaling, the lossless-plus-preview TIFF case, and each failure code.
- `tests/tool.spec.ts` pins the attachment value and runs the external fallback through a real Node subprocess.
- `scripts/smoke.ts` is the manual real-camera check.

## Alternatives considered

**Bundle a libraw WASM build.** Rejected because the build is large, its LGPL/CDDL licensing needs review, and its 1.6.0 Node build fails outside a Worker (`Worker is not defined`), while the extra quality is invisible after the 2048 px normalization.

**Link a native LibRaw binding.** Rejected because native addons must match the Electron ABI and may need install scripts; a profile-installed bundle cannot rebuild per host.

**Always run dcraw.** Rejected as the default because it adds an external dependency users must install, while most formats already carry a usable preview.

**Decode the sensor data in JavaScript.** Rejected because a correct demosaic, color matrix, and white balance is a project of its own, and the model does not need it.

## Consequences

Preview dynamic range is the camera JPEG's, not the sensor's. CR3, RAF, and X3F files without a JPEG preview need `externalCommand`. The bundle stays pure JavaScript with no build step. Memory stays bounded by `maxRawBytes`; the external tier bypasses that bound by passing a path instead of bytes.
