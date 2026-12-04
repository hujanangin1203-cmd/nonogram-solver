// Nonogram solver: exact DP line solving, cell probing, line-placement probing and
// depth-first search over line placements (single-cell branch as fallback).
// Written from scratch for the make.fun nonogram-solver-01 bounty.
//
// A grid is an Int8Array, 0 unknown, 1 filled, 2 empty. Clues are arrays of block
// lengths, one per row (top to bottom) and per column (left to right).
// The program is deterministic: every budget is counted in work units (line solves
// and placement enumerations), never wall-clock; iteration order is fixed and there
// is no randomness, so two executions write the same bytes.
//
// Usage (as the entry): node /bot/main.ts reads /input/<id>/puzzle.txt and writes
// /output/<id>/solution.txt ('#' filled, '.' empty, one line per row).
// Local run: MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0, FILLED = 1, EMPTY = 2;

function parsePuzzle(text) {
  const lines = text.trim().split('\n');
  const [w, h] = lines[0].split(' ').map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number));
  return { width: w, height: h, rows: lines.slice(1, 1 + h).map(clue), cols: lines.slice(1 + h, 1 + h + w).map(clue) };
}

// ---- scratch buffers for the line DP (reused; solveLine is never re-entrant) ----
let _fwd = new Uint8Array(0), _bwd = new Uint8Array(0), _preF = new Int32Array(0), _preE = new Int32Array(0);
let _canE = new Uint8Array(0), _canF = new Uint8Array(0), _capL = 0, _capK = 0;

// Exact line solve by forward/backward DP: writes the cells every placement consistent
// with `line` and `clue` agrees on into `out` (0 = still unknown). Returns 1 when the
// line is consistent, 0 on contradiction.
function solveLine(line, clue, out) {
  const L = line.length, k = clue.length;
  if (L > _capL || k > _capK) {
    _capL = Math.max(_capL, L); _capK = Math.max(_capK, k);
    _fwd = new Uint8Array((_capK + 1) * (_capL + 1));
    _bwd = new Uint8Array((_capK + 1) * (_capL + 1));
    _preF = new Int32Array(_capL + 1); _preE = new Int32Array(_capL + 1);
    _canE = new Uint8Array(_capL); _canF = new Uint8Array(_capL);
  }
  const W = L + 1, fwd = _fwd, bwd = _bwd, preF = _preF, preE = _preE, canE = _canE, canF = _canF;
  const idx = (j, i) => j * W + i;
  for (let i = 0; i < L; i++) {
    preF[i + 1] = preF[i] + (line[i] === FILLED ? 1 : 0);
    preE[i + 1] = preE[i] + (line[i] === EMPTY ? 1 : 0);
  }
  const noF = (a, b) => preF[b] - preF[a] === 0;
  const noE = (a, b) => preE[b] - preE[a] === 0;
  for (let i = 0; i <= L; i++) fwd[idx(0, i)] = noF(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    for (let i = 0; i <= L; i++) {
      let ok = 0;
      if (i > 0 && fwd[idx(j, i - 1)] && line[i - 1] !== FILLED) ok = 1;
      const s = i - len;
      if (!ok && s >= 0 && noE(s, i)) {
        if (j === 1) ok = fwd[idx(0, s)] ? 1 : 0;
        else if (s >= 1 && line[s - 1] !== FILLED && fwd[idx(j - 1, s - 1)]) ok = 1;
      }
      fwd[idx(j, i)] = ok;
    }
  }
  if (!fwd[idx(k, L)]) return 0;
  for (let i = 0; i <= L; i++) bwd[idx(k, i)] = noF(i, L) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j];
    for (let i = L; i >= 0; i--) {
      let ok = 0;
      if (i < L && line[i] !== FILLED && bwd[idx(j, i + 1)]) ok = 1;
      const e = i + len;
      if (!ok && e <= L && noE(i, e)) {
        if (j === k - 1) ok = bwd[idx(k, e)] ? 1 : 0;
        else if (e < L && line[e] !== FILLED && bwd[idx(j + 1, e + 1)]) ok = 1;
      }
      bwd[idx(j, i)] = ok;
    }
  }
  canE.fill(0); canF.fill(0);
  for (let c = 0; c < L; c++) {
    if (line[c] === FILLED) { canF[c] = 1; continue; }
    for (let j = 0; j <= k; j++) if (fwd[idx(j, c)] && bwd[idx(j, c + 1)]) { canE[c] = 1; break; }
  }
  for (let j = 0; j < k; j++) {
    const len = clue[j];
    for (let s = 0; s + len <= L; s++) {
      if (!noE(s, s + len)) continue;
      const left = j === 0 ? !!fwd[idx(0, s)] : (s >= 1 && line[s - 1] !== FILLED && !!fwd[idx(j, s - 1)]);
      if (!left) continue;
      const e = s + len;
      const right = j === k - 1 ? !!bwd[idx(k, e)] : (e < L && line[e] !== FILLED && !!bwd[idx(j + 1, e + 1)]);
      if (!right) continue;
      for (let c = s; c < e; c++) canF[c] = 1;
    }
  }
  for (let c = 0; c < L; c++) {
    if (line[c] === FILLED) { out[c] = FILLED; continue; }
    const f = canF[c] === 1, e = canE[c] === 1;
    if (!f && !e) return 0;
    out[c] = f && e ? UNKNOWN : f ? FILLED : EMPTY;
  }
  return 1;
}

// All placements of a line's blocks consistent with its known cells, as BigInt
// filled-masks (bit x = filled), or null when there are more than `cap`.
function linePlacements(line, clue, cap) {
  const L = line.length, k = clue.length;
  const out = [];
  const place = (j, pos, mask) => {
    if (out.length > cap) return;
    if (j === k) {
      const from = j === 0 ? 0 : pos - 1;
      for (let i = from; i < L; i++) if (line[i] === FILLED) return;
      out.push(mask);
      return;
    }
    const len = clue[j];
    let minRest = 0;
    for (let t = j; t < k; t++) minRest += clue[t] + (t > j ? 1 : 0);
    for (let s = pos; s + minRest <= L; s++) {
      let bad = false;
      for (let i = s; i < s + len; i++) if (line[i] === EMPTY) { bad = true; break; }
      // A FILLED cell at s must be covered by this block: no later start can cover it.
      if (bad) { if (line[s] === FILLED) break; continue; }
      let filledGap = false;
      for (let i = pos; i < s; i++) if (line[i] === FILLED) { filledGap = true; break; }
      if (filledGap) break;
      const e = s + len;
      if (e < L && line[e] === FILLED) continue; // separator cell must not be FILLED
      let m = mask;
      for (let i = s; i < s + len; i++) m |= (1n << BigInt(i));
      place(j + 1, s + len + 1, m);
      if (out.length > cap) return;
      if (line[s] === FILLED) break;
    }
  };
  place(0, 0, 0n);
  return out.length > cap ? null : out;
}

function makeSolver(puzzle, budget) {
  const { width: W, height: H, rows, cols } = puzzle;
  const state = { work: 0, budget, aborted: false, nodes: 0 };
  const rowBuf = new Int8Array(W), rowOut = new Int8Array(W);
  const colBuf = new Int8Array(H), colOut = new Int8Array(H);

  function lineCells(grid, isRow, i, buf) {
    if (isRow) { for (let x = 0; x < W; x++) buf[x] = grid[i * W + x]; }
    else { for (let y = 0; y < H; y++) buf[y] = grid[y * W + i]; }
  }
  function applyLine(grid, isRow, i, mask, len) {
    for (let c = 0; c < len; c++) {
      const v = (mask >> BigInt(c)) & 1n ? FILLED : EMPTY;
      if (isRow) grid[i * W + c] = v; else grid[c * W + i] = v;
    }
  }
  function unknownCount(grid) { let n = 0; for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) n++; return n; }

  // Line solving to a fixed point. Mutates grid. 'solved' | 'stuck' | 'contradiction' | 'aborted'.
  function propagate(grid, dirtyR, dirtyC) {
    const rD = dirtyR ?? new Uint8Array(H).fill(1);
    const cD = dirtyC ?? new Uint8Array(W).fill(1);
    for (let more = true; more; ) {
      more = false;
      for (let y = 0; y < H; y++) {
        if (!rD[y]) continue; rD[y] = 0;
        let unk = 0; for (let x = 0; x < W; x++) if (grid[y * W + x] === UNKNOWN) unk++;
        if (!unk) continue;
        if (++state.work > state.budget) { state.aborted = true; return 'aborted'; }
        lineCells(grid, true, y, rowBuf);
        if (!solveLine(rowBuf, rows[y], rowOut)) return 'contradiction';
        for (let x = 0; x < W; x++) if (rowOut[x] !== UNKNOWN && grid[y * W + x] === UNKNOWN) { grid[y * W + x] = rowOut[x]; cD[x] = 1; more = true; }
      }
      for (let x = 0; x < W; x++) {
        if (!cD[x]) continue; cD[x] = 0;
        let unk = 0; for (let y = 0; y < H; y++) if (grid[y * W + x] === UNKNOWN) unk++;
        if (!unk) continue;
        if (++state.work > state.budget) { state.aborted = true; return 'aborted'; }
        lineCells(grid, false, x, colBuf);
        if (!solveLine(colBuf, cols[x], colOut)) return 'contradiction';
        for (let y = 0; y < H; y++) if (colOut[y] !== UNKNOWN && grid[y * W + x] === UNKNOWN) { grid[y * W + x] = colOut[y]; rD[y] = 1; more = true; }
      }
    }
    for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return 'stuck';
    return 'solved';
  }

  // One trial: set a cell, propagate from its row/column only.
  function trial(grid, cell, value) {
    const g = grid.slice();
    g[cell] = value;
    const rD = new Uint8Array(H), cD = new Uint8Array(W);
    rD[(cell / W) | 0] = 1; cD[cell % W] = 1;
    return { status: propagate(g, rD, cD), grid: g };
  }

  // Cell probing: every unknown cell tried both ways; a value that contradicts is ruled
  // out, cells both trials agree on are set. `cap` bounds this call's work (hitting it
  // just stops probing). A pass that settles almost nothing ends probing early, so raw
  // puzzles where probing cannot move do not burn the budget.
  function probeCells(grid, cap) {
    const startWork = state.work;
    for (let pass = 0; pass < 100; pass++) {
      const unkBefore = unknownCount(grid);
      let moved = false;
      for (let cell = 0; cell < grid.length; cell++) {
        if (grid[cell] !== UNKNOWN) continue;
        if (state.work - startWork > cap) return 'stuck';
        const a = trial(grid, cell, FILLED);
        if (a.status === 'aborted') return 'aborted';
        if (a.status === 'solved') { grid.set(a.grid); return 'solved'; }
        const b = trial(grid, cell, EMPTY);
        if (b.status === 'aborted') return 'aborted';
        if (b.status === 'solved') { grid.set(b.grid); return 'solved'; }
        if (a.status === 'contradiction' && b.status === 'contradiction') return 'contradiction';
        if (a.status === 'contradiction') { grid.set(b.grid); moved = true; continue; }
        if (b.status === 'contradiction') { grid.set(a.grid); moved = true; continue; }
        let changed = false;
        for (let i = 0; i < grid.length; i++) {
          if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) { grid[i] = a.grid[i]; changed = true; }
        }
        if (changed) {
          moved = true;
          const s2 = propagate(grid);
          if (s2 !== 'stuck') return s2;
        }
      }
      if (!moved) break;
      const settled = unkBefore - unknownCount(grid);
      if (unkBefore > 100 && settled < Math.max(10, unkBefore * 0.02)) break;
      const s = propagate(grid);
      if (s !== 'stuck') return s;
    }
    return 'stuck';
  }

  // Line-placement probing: lines with 2..maxPl placements are tried one by one;
  // placements that contradict are dropped and cells all kept placements agree on set.
  function probeLines(grid, maxPl, cap) {
    const startWork = state.work;
    for (let pass = 0; pass < 2; pass++) {
      let moved = false;
      for (let isRow = 0; isRow < 2; isRow++) {
        const n = isRow ? H : W, len = isRow ? W : H;
        const buf = new Int8Array(len);
        for (let i = 0; i < n; i++) {
          if (state.work - startWork > cap) return 'stuck';
          lineCells(grid, !!isRow, i, buf);
          let unk = 0; for (let c = 0; c < len; c++) if (buf[c] === UNKNOWN) unk++;
          if (!unk) continue;
          const clue = isRow ? rows[i] : cols[i];
          const pls = linePlacements(buf, clue, maxPl);
          if (!pls || pls.length < 2) continue;
          state.work += pls.length;
          if (state.work > state.budget) { state.aborted = true; return 'aborted'; }
          const keep = [];
          for (const m of pls) {
            const g = grid.slice();
            applyLine(g, !!isRow, i, m, len);
            const rD = new Uint8Array(H), cD = new Uint8Array(W);
            if (isRow) { for (let x = 0; x < W; x++) cD[x] = 1; }
            else { for (let y = 0; y < H; y++) rD[y] = 1; }
            const s = propagate(g, rD, cD);
            if (s === 'aborted') return 'aborted';
            if (s === 'solved') { grid.set(g); return 'solved'; }
            if (s === 'stuck') keep.push(m);
          }
          if (keep.length === 0) return 'contradiction';
          if (keep.length < pls.length) {
            let allF = keep[0], anyF = keep[0];
            for (const m of keep) { allF &= m; anyF |= m; }
            for (let c = 0; c < len; c++) {
              const idx = isRow ? i * W + c : c * W + i;
              if (grid[idx] !== UNKNOWN) continue;
              if ((allF >> BigInt(c)) & 1n) { grid[idx] = FILLED; moved = true; }
              else if (!((anyF >> BigInt(c)) & 1n)) { grid[idx] = EMPTY; moved = true; }
            }
          }
        }
      }
      if (!moved) break;
      const s = propagate(grid);
      if (s !== 'stuck') return s;
    }
    return 'stuck';
  }

  // Branch line: fewest placements (cap 64). Falls back to a single cell (first unknown
  // cell of the line with fewest unknowns) when no line qualifies.
  function pickBranch(grid) {
    let best = null;
    let cellFallback = null;
    for (let isRow = 0; isRow < 2; isRow++) {
      const n = isRow ? H : W, len = isRow ? W : H;
      const buf = new Int8Array(len);
      for (let i = 0; i < n; i++) {
        lineCells(grid, !!isRow, i, buf);
        let unk = 0, first = -1;
        for (let c = 0; c < len; c++) if (buf[c] === UNKNOWN) { unk++; if (first < 0) first = c; }
        if (!unk) continue;
        if (!cellFallback || unk < cellFallback.unk) {
          cellFallback = { unk, cell: isRow ? i * W + first : first * W + i };
        }
        const clue = isRow ? rows[i] : cols[i];
        const pls = linePlacements(buf, clue, 64);
        if (!pls || pls.length < 2) continue;
        state.work += pls.length;
        if (state.work > state.budget) { state.aborted = true; return null; }
        if (!best || pls.length < best.pls.length) best = { isRow: !!isRow, i, pls };
        if (pls.length === 2) return best;
      }
    }
    return best ?? (cellFallback ? { cell: cellFallback.cell } : null);
  }

  function dfs(grid, depth) {
    if (state.aborted) return null;
    state.nodes++;
    let s = propagate(grid);
    if (s === 'solved') return grid;
    if (s !== 'stuck') return null;
    if (depth === 0) {
      s = probeCells(grid, 120000);
      if (s === 'solved') return grid;
      if (s === 'contradiction' || s === 'aborted') return null;
      if (s === 'stuck') { const p = propagate(grid); if (p === 'solved') return grid; if (p !== 'stuck') return null; }
    } else if (depth === 1) {
      s = probeLines(grid, 8, 8000);
      if (s === 'solved') return grid;
      if (s === 'contradiction' || s === 'aborted') return null;
      if (s === 'stuck') { const p = propagate(grid); if (p === 'solved') return grid; if (p !== 'stuck') return null; }
    }
    const br = pickBranch(grid);
    if (!br || state.aborted) return null;
    if (br.cell !== undefined) {
      for (const v of [FILLED, EMPTY]) {
        const g = grid.slice();
        g[br.cell] = v;
        const r = dfs(g, depth + 1);
        if (r) return r;
        if (state.aborted) return null;
      }
      return null;
    }
    const len = br.isRow ? W : H;
    for (const m of br.pls) {
      const g = grid.slice();
      applyLine(g, br.isRow, br.i, m, len);
      const r = dfs(g, depth + 1);
      if (r) return r;
      if (state.aborted) return null;
    }
    return null;
  }

  function solve() {
    const grid = new Int8Array(W * H);
    const r = dfs(grid, 0);
    return { solution: r, work: state.work, aborted: state.aborted, nodes: state.nodes };
  }
  return { solve, state };
}

// Work budget per puzzle by its larger side, and a global cap across the set.
// Small puzzles need under a thousand units; the mid-size ones need up to ~80k;
// the large ones are effectively out of reach of this search, so they get a bounded
// share instead of eating the whole wall budget.
function budgetFor(puzzle) {
  const side = Math.max(puzzle.width, puzzle.height);
  if (side <= 30) return 30000;
  if (side <= 50) return 200000;
  return 100000;
}

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const GLOBAL_BUDGET = 800000;
let spent = 0;
const ids = readdirSync(I).sort();
const puzzles = ids.map((id) => ({ id, puzzle: parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8')) }));
// Bank the easy points first: smallest puzzles first.
puzzles.sort((a, b) => (a.puzzle.width * a.puzzle.height) - (b.puzzle.width * b.puzzle.height));
for (const { id, puzzle } of puzzles) {
  const budget = Math.min(budgetFor(puzzle), Math.max(0, GLOBAL_BUDGET - spent));
  const solver = makeSolver(puzzle, budget);
  const { solution, work } = solver.solve();
  spent += work;
  const grid = solution ?? new Int8Array(puzzle.width * puzzle.height);
  const lines = [];
  for (let y = 0; y < puzzle.height; y++) {
    let row = '';
    for (let x = 0; x < puzzle.width; x++) row += grid[y * puzzle.width + x] === FILLED ? '#' : '.';
    lines.push(row);
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), lines.join('\n') + '\n');
}
