# Agent Note: Six gates instead of a prose checklist

Status: implemented

## Problem

A single-package repository can carry the harness's agent-native mechanisms without its scale. The failure mode to avoid is a `CONTRIBUTING.md` full of "must" and "never" that nothing executes: agents skip it, and the rules drift from the tree within weeks.

## Decision

Six gates run from one runner (`scripts/run-gates.ts`) with declared `needs` edges and a validated graph:

- `doc-budgets` — every standing document has a word ceiling in `scripts/doc-budgets.json`.
- `agent-instructions` — required sections exist; `CLAUDE.md` is a pointer, not a second copy.
- `plugin-manifest` — exports, `dsh.bundle.patch`, `files`, and the pure-JavaScript dependency allowlist.
- `locale-parity` — `en`/`zh` keys match and display copy is non-empty.
- `agent-notes` — dated tree, lifecycle skeleton, alternatives mandatory.
- `export-jsdoc` — every exported binding documents its contract.

Prose links to these gates; it does not repeat their rules.

## Verification

`npm run gate` is the evidence, and `npm run check` runs it beside typecheck and coverage. `tests/gates.spec.ts` covers the pure helpers (word counting, locale flattening, note skeletons, JSDoc scanning, graph ordering) so a gate change fails a spec, not only a review.

## Alternatives considered

**Copy the harness's 88 verify scripts.** Rejected because they encode a monorepo's ownership model (packages, client faces, generated catalogs) that this repository does not have; most would be no-ops.

**Rely on review and a checklist.** Rejected because the same checklist already exists in the harness's prose and still needed gates to stay true.

**One monolithic check script.** Rejected because a single failure hides the rest and cannot express "run this only after that".

## Consequences

Adding a rule means adding a gate module and a spec, which is slower than writing a sentence. In exchange, the rules that exist are enforced on every `npm run check`, including in CI on Windows and Linux.
