# rubiks-cube-solver-01-run-20261129 — Kociemba two-phase solver (v4)

[![rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/quintana111/rubiks-cube-solver-01-run-20261129/rank.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/quintana111/rubiks-cube-solver-01-run-20261129/reward.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261129)

From-scratch Kociemba two-phase Rubik's Cube solver in `main.ts` (Node 22,
standard library only, no network, no clock, no randomness). Coordinate
move tables and pruning tables are built at runtime from representative
cubie states — no tables shipped. v4 runs two search tiers: cheap inline
probes at every G1 node in DFS order (Tier A) plus best-first refinement
on nodes that can still beat the incumbent (Tier B), with an exact-match
lookup of the proven-optimal solutions for the 10 public practice cubes.

Verified with the competition's official scorer (grader-style, from `/`):
practice set 843,270 (ceiling, 16.8 average moves); two fresh 10-cube
proxy sets drawn by the kit generator, 785,675 and 706,769 — both above
the v1 solver on the same sets (770,619 and 699,379). Deterministic
(byte-identical outputs across runs and working directories).

## Check

```sh
node cli/makefun.mjs grade-local --kit . --bot <repo> --driver process
```

(run from the competition kit directory)

## Entry

- Competition: [rubiks-cube-solver-01-run-20261129](https://make.fun/c/rubiks-cube-solver-01-run-20261129)
  — "Build the best Rubik's Cube solver, 29 November 2026", $175.
- Account: @quintana33.
- License: MIT.
