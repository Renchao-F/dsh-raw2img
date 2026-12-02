# AGENTS.md

`dsh-raw2img` is a DeepSeek Harness (DSH) bundle that turns camera RAW files into PNG previews the model can inspect. It ships as plain ESM JavaScript: no build step, no native addon, and no profile edits.

Read [docs/design/agent-native-repo-rules.md](docs/design/agent-native-repo-rules.md) for why this repository is shaped this way, and [docs/architecture.md](docs/architecture.md) before changing the decode pipeline.

## Commands

```sh
npm install               # Node 22+, pure-JavaScript runtime dependencies
npm test                  # unit specs (vitest)
npm run test:coverage     # specs plus coverage thresholds; the CI evidence
npm run typecheck         # tsc over src (checkJs), tests, and scripts
npm run gate              # repository gates: budgets, toolchain, manifest, locales, notes, JSDoc
npm run check             # typecheck + gate + coverage; run before claiming done
```

`npm run gate -- --list` lists gate ids; `--quick` runs the build-free subset. A gate failure prints every violation it found, so fix the list rather than one line at a time.

## Layout

- `src/index.js` — plugin entry: `name`, `inject`, `Config`, and the attachments scope.
- `src/tool.js` — the `raw_to_png` definition, envelope text, and renderer.
- `src/raw2img.js` — path resolution, decode, byte-budget encode, attachment commit.
- `src/route.js` — refuses text-only routes before any file or attachment work.
- `src/config.js` — schemastery `Config` and the standalone validator.
- `client.js` — browser half: the `raw_to_png` preview card loaded by the ModuleLoader; no build step.
- `src/core/` — pure decoders: container sniffing, TIFF/EXIF walking, JPEG scanning, transforms, PNG, PPM, typed errors.
- `tests/` — `*.spec.ts` beside the behavior they pin; `tests/helpers/` builds synthetic fixtures, so CI needs no camera files.
- `scripts/gates/` — one module per rule; `scripts/run-gates.ts` validates and orders them.
- `docs/` — architecture and design records; `.agents/notes/` — decision records; `.agents/skills/` — repeatable procedures.

## Rules

- **One home per fact.** Runtime contracts live in [docs/architecture.md](docs/architecture.md), rationale in `.agents/notes/`, standing orders here, and numeric budgets in `scripts/doc-budgets.json`. Link, never restate.
- **Subtree `AGENTS.md` only for subtree-only rules.** Add one only when the rule applies inside that subtree alone, a gate cannot express it, and agents edit the subtree often; keep it under 300 words and never restate this file.
- **Mechanically checkable rules become gates.** Add the check to `scripts/gates/` and register it in `scripts/run-gates.ts`; prose alone rots.
- **A gate proves rejection.** When you add or change one, include an input it must reject, not only the current tree it accepts.
- **Tests describe behavior** and live in `tests/**/*.spec.ts`. Build inputs with `tests/helpers/fixtures.ts`; never commit camera files.
- **No hardcoded tunables.** Deployment-varying choices are validated fields in `src/config.js`, changeable from `cordis.yml`; protocol constants (JPEG markers, PNG chunks) stay in the decoders.
- **Runtime dependencies stay pure JavaScript.** The allowlist lives in the plugin-manifest gate; native addons and Electron-ABI modules are rejected. The optional external decoder is a subprocess, never a linked library.
- **Client code stays build-free.** `client.js` is plain JS loaded by `window.__ModuleLoader__`; never install a second React or add JSX/bundler steps, and route card copy through the `raw2img` locale namespace.
- **Failure codes are API.** Extend `RAW2IMG_ERROR_CODES`; never reuse a code for a new meaning. Every message names the file and the remedy, because the model only sees `Error: <message>`.
- **No build artifacts.** The shipped code is `src/**/*.js`; do not add `lib/`, `dist/`, or a bundler.
- **No profile writes.** Installation belongs to `plugin_manager`; this repository never edits a profile's `package.json`, `cordis.patch.yml`, or `node_modules`.
- **Attachments are the only output.** The tool registers inside `ctx.inject(['attachments'], ...)`; do not add a `node:fs` fallback for writing PNGs.
- **CLAUDE.md is a pointer.** Edit `AGENTS.md`; the gate accepts a symlink or the `@AGENTS.md` pointer file that Windows checkouts produce.
- **Agent Notes record decisions, not chores.** Mechanical edits need none. Implemented notes state present-tense reality and always keep `## Alternatives considered`.
- **Locale owns display copy.** Plugin titles and descriptions live in `locale/*.json`; code and docs never duplicate them.
- **Files end with exactly one trailing newline.**

## Done means

1. `npm run check` passes.
2. A behavior change has a spec that failed before the change.
3. A rule stated in prose has a gate, or is a link to one.
4. New user-visible copy is in both locale files.
5. You can name the one place the new fact lives.
