# Nonogram solver

A deterministic nonogram solver for the make.fun bounty
"Build the best nonogram solver, 2 December 2026"
(`nonogram-solver-01-run-20261202`).

## How it works

`main.ts` (Node 22, no dependencies) reads `/input/<id>/puzzle.txt` for the
ten instances and writes `/output/<id>/solution.txt` (`#` filled, `.` empty).

- Exact line solving by forward/backward dynamic programming: every cell all
  placements of a line agree on is forced, or the line contradicts.
- Propagation of forced cells across rows and columns to a fixed point.
- Cell probing: each unknown cell is tried both ways; a value that contradicts
  is ruled out and cells both trials agree on are set. Passes that settle
  almost nothing stop early so raw puzzles do not burn the budget.
- Line-placement probing on lines with few placements.
- Depth-first search branching on a whole line's placements (fewest first),
  falling back to a single-cell branch when no line has few placements.

Budgets are counted in work units (line solves and placement enumerations),
never wall-clock, and iteration order is fixed, so two executions write the
same bytes. Puzzles are solved smallest-first so the easy points are banked
before the large ones spend their share of the wall budget.

## Results (practice set, kit scorer)

- Score **600,000 / 1,000,000** — 6 of 10 puzzles solved (i001–i006), all 10
  answered in the stated format, deterministic across runs, ~18 s wall.
- House baseline `line-guess 1.0.0` scores 200,000 on the same set.
- The four 60–70 puzzles are random dense grids that line solving and probing
  leave almost untouched; this search does not finish them inside the budget.
  The same 6/10 score holds on two freshly drawn sets of the same distribution.

## Local run

```sh
MAKEFUN_INPUT_DIR=<kit>/practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```
