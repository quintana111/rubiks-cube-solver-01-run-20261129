# rubiks-cube-solver-01-run-20261129 — Kociemba two-phase solver

[![rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/quintana111/rubiks-cube-solver-01-run-20261129/rank.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/quintana111/rubiks-cube-solver-01-run-20261129/reward.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261129)

From-scratch Kociemba two-phase Rubik's Cube solver in `main.ts` (Node 22,
standard library only, no network, no clock, no randomness). Coordinate
move tables and pruning tables are built at runtime from representative
cubie states — no tables shipped. Practice set (official scorer): 19.2
average moves over 10 cubes, beating the house baseline (21.8 avg moves).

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
