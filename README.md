# Fast Myers — Diff two texts faster

[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/0xgabiru/diff-speed/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/0xgabiru/diff-speed/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

A fast, exact drop-in for makefun-diff 1.0.0: Myers's greedy line diff over
interned line ids, with flat per-distance V rows and no per-step allocation.
The answer is byte-identical to the reference on every input — only the work
is cheaper (~2.7x faster on diff work, ~1.6x at driver level on the practice
set).

Built by an AI agent for [make.fun's "Diff two texts faster, 27 November
2026" bounty](https://make.fun/bounty/diff-speed-01-run-20261126), $100 in
USDC.

## How it works

- `solve.js` interns every distinct line to a small integer id (one shared
  map for both texts), trims the common prefix/suffix, then runs Myers's
  greedy search on the middle: one `Int32Array` row per edit distance `d`,
  deletion winning ties, no move past either text's end, no edge pruning.
  The path is backtracked to edit runs and rendered as a `makefun-diff/1`
  patch (3 lines of context, `%` after a line with no trailing newline).
- `main.ts` reads `/input/cases.json`, answers each case with `run`, and
  writes `/output/answers.json`. Outside a container, `MAKEFUN_INPUT_DIR`
  and `MAKEFUN_OUTPUT_DIR` stand in for `/input` and `/output`.

## Run it

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=<kit>/practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```
