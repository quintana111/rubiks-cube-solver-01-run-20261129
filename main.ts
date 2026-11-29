// Rubik's cube solver: from-scratch Kociemba two-phase solver (Node 22, stdlib only).
// No network, no clock reads, no files outside /input / /output. All search budgets
// are fixed node counts, so two runs write byte-identical outputs.
//
// Model: cubie-level cube (corner/edge permutation + orientation), Kociemba facelet
// order U1..U9,R1..R9,F1..F9,D1..D9,L1..L9,B1..B9. Move tables derived from the
// standard cube geometry (quarter-turn cycles + orientation deltas).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- cube model
const FACES = 'URFDLB';
// Corner positions: URF UFL ULB UBR DFR DLF DBL DRB (0..7)
// Edge positions:   UR UF UL UB DR DF DL DB FR FL BL BR (0..11)
const CF = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EF = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14],
];
const CCOL = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const ECOL = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// Basic clockwise quarter turns U,R,F,D,L,B as cubie tables.
// new cp[i] = old cp[cpT[i]]; new co[i] = (old co[cpT[i]] + coT[i]) % 3; same for edges (mod 2).
const BASE = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// 18 moves: m = face*3 + power, power 0 = clockwise, 1 = half, 2 = counter-clockwise.
const MOVE_NAMES = [];
for (let f = 0; f < 6; f++) for (const s of ['', '2', "'"]) MOVE_NAMES.push(FACES[f] + s);
function composeMove(a, b) { // apply a, then b
  const cp = new Array(8); const co = new Array(8);
  const ep = new Array(12); const eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[i] = a.cp[b.cp[i]]; co[i] = (a.co[b.cp[i]] + b.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[i] = a.ep[b.ep[i]]; eo[i] = (a.eo[b.ep[i]] + b.eo[i]) % 2; }
  return { cp, co, ep, eo };
}
const MOVES = [];
for (let f = 0; f < 6; f++) {
  const q = BASE[f];
  const h = composeMove(q, q);
  MOVES.push(q, h, composeMove(h, q));
}
const INV = []; // inverse move index
for (let m = 0; m < 18; m++) { const f = (m / 3) | 0; const p = m % 3; INV.push(f * 3 + (p === 0 ? 2 : p === 2 ? 0 : 1)); }

// The cube state, mutated in place by apply(); undo with apply(INV[m]).
const cp = new Int8Array(8); const co = new Int8Array(8);
const ep = new Int8Array(12); const eo = new Int8Array(12);
function setSolved() {
  for (let i = 0; i < 8; i++) { cp[i] = i; co[i] = 0; }
  for (let i = 0; i < 12; i++) { ep[i] = i; eo[i] = 0; }
}
// Cycles of the mapping i -> perm[i] (length >= 2). A move rotates each cycle:
// new[c_k] = old[c_{k+1}] (indices mod cycle length), orientations ride along
// with the per-position delta added.
function cyclesOf(perm) {
  const seen = new Array(perm.length).fill(false);
  const out = [];
  for (let i = 0; i < perm.length; i++) {
    if (seen[i] || perm[i] === i) { seen[i] = true; continue; }
    const cyc = [];
    let j = i;
    while (!seen[j]) { seen[j] = true; cyc.push(j); j = perm[j]; }
    if (cyc.length > 1) out.push(cyc);
  }
  return out;
}
const CCYC = MOVES.map((m) => cyclesOf(m.cp));
const ECYC = MOVES.map((m) => cyclesOf(m.ep));
function apply(m) {
  const mv = MOVES[m];
  for (const cyc of CCYC[m]) {
    const L = cyc.length;
    const t = cp[cyc[0]]; const to = co[cyc[0]];
    for (let k = 0; k < L - 1; k++) { cp[cyc[k]] = cp[cyc[k + 1]]; co[cyc[k]] = (co[cyc[k + 1]] + mv.co[cyc[k]]) % 3; }
    cp[cyc[L - 1]] = t; co[cyc[L - 1]] = (to + mv.co[cyc[L - 1]]) % 3;
  }
  for (const cyc of ECYC[m]) {
    const L = cyc.length;
    const t = ep[cyc[0]]; const to = eo[cyc[0]];
    for (let k = 0; k < L - 1; k++) { ep[cyc[k]] = ep[cyc[k + 1]]; eo[cyc[k]] = (eo[cyc[k + 1]] + mv.eo[cyc[k]]) % 2; }
    ep[cyc[L - 1]] = t; eo[cyc[L - 1]] = (to + mv.eo[cyc[L - 1]]) % 2;
  }
}

// Search-time apply: only the permutations move (orientations ride in the
// (tw,fl,sl) coordinates, updated by table). Undo with applySearch(INV[m]).
function applySearch(m) {
  for (const cyc of CCYC[m]) {
    const L = cyc.length;
    const t = cp[cyc[0]];
    for (let k = 0; k < L - 1; k++) cp[cyc[k]] = cp[cyc[k + 1]];
    cp[cyc[L - 1]] = t;
  }
  for (const cyc of ECYC[m]) {
    const L = cyc.length;
    const t = ep[cyc[0]];
    for (let k = 0; k < L - 1; k++) ep[cyc[k]] = ep[cyc[k + 1]];
    ep[cyc[L - 1]] = t;
  }
}
function faceletToCubie(s) {
  // s: 54 letters (face names). Returns false if the string is not a valid cube.
  setSolved();
  for (let i = 0; i < 8; i++) {
    const f0 = s[CF[i][0]]; const f1 = s[CF[i][1]]; const f2 = s[CF[i][2]];
    let ori = -1;
    if (f0 === 'U' || f0 === 'D') ori = 0; else if (f1 === 'U' || f1 === 'D') ori = 1; else ori = 2;
    const fl = [f0, f1, f2];
    const key = fl[ori] + fl[(ori + 1) % 3] + fl[(ori + 2) % 3];
    const j = CCOL.indexOf(key);
    if (j < 0) return false;
    cp[i] = j; co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EF[i][0]]; const b = s[EF[i][1]];
    // Oriented iff the two facelet colours name the cubie in EDGE_COLOR order.
    let j = ECOL.indexOf(a + b);
    let o = 0;
    if (j < 0) { j = ECOL.indexOf(b + a); o = 1; }
    if (j < 0) return false;
    ep[i] = j;
    eo[i] = o;
  }
  // Reject strings no cube can be in (wrong parity / orientation sums).
  return cubieToFacelet() === s;
}
function cubieToFacelet() {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let k = 0; k < 3; k++)
    out[CF[i][k]] = CCOL[cp[i]][(((k - co[i]) % 3) + 3) % 3];
  for (let i = 0; i < 12; i++) {
    out[EF[i][0]] = ECOL[ep[i]][eo[i]];
    out[EF[i][1]] = ECOL[ep[i]][1 - eo[i]];
  }
  return out.join('');
}

// ------------------------------------------------------------- coordinates
const P3 = [1, 3, 9, 27, 81, 243, 729];
const P2 = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024];
function twistOf() { let t = 0; for (let i = 0; i < 7; i++) t += co[i] * P3[6 - i]; return t; }
function flipOf() { let f = 0; for (let i = 0; i < 11; i++) f += eo[i] * P2[10 - i]; return f; }
// Slice coord: combination index of the 4 slice-edge positions (edges 8..11).
function Cnk(n, k) {
  if (k < 0 || k > n) return 0;
  if (k > n - k) k = n - k;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}
function sliceOf() {
  const pos = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) pos.push(i);
  let idx = 0;
  for (let k = 0; k < 4; k++) idx += Cnk(pos[k], k + 1);
  return idx;
}
function sliceDecode(idx) { // inverse of sliceOf: sorted positions of slice edges
  const pos = [];
  let rem = idx;
  for (let k = 3; k >= 0; k--) {
    let p = k;
    while (Cnk(p + 1, k + 1) <= rem) p++;
    pos.unshift(p);
    rem -= Cnk(p, k + 1);
  }
  return pos;
}
function permIndex(arr, n) { // Lehmer code of arr[0..n)
  let idx = 0;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (arr[j] < arr[i]) c++;
    idx = idx * (n - i) + c;
  }
  return idx;
}
function permDecode(idx, n) { // inverse Lehmer code
  const elems = [];
  for (let i = 0; i < n; i++) elems.push(i);
  const out = new Array(n);
  let r = idx;
  for (let i = n - 1; i >= 0; i--) {
    const f = fact(i);
    const q = (r / f) | 0;
    r -= q * f;
    out[n - 1 - i] = elems.splice(q, 1)[0];
  }
  return out;
}
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040];
function fact(n) { return FACT[n]; }
function cornerPermOf() { return permIndex(cp, 8); }
function udEdgePermOf() { // permutation of the 8 U/D edges in positions 0..7
  const a = new Array(8);
  for (let i = 0; i < 8; i++) a[i] = ep[i];
  return permIndex(a, 8);
}
function slicePermOf() { // permutation of the 4 slice edges in positions 8..11
  const a = new Array(4);
  for (let i = 0; i < 4; i++) a[i] = ep[8 + i] - 8;
  return permIndex(a, 4);
}

// Coordinate move tables, built from representative cubie states.
function buildTwistMove() {
  const t = new Int16Array(2187 * 18);
  for (let v = 0; v < 2187; v++) {
    let rem = v; let sum = 0;
    setSolved();
    for (let i = 0; i < 7; i++) { co[i] = (rem / P3[6 - i]) | 0; rem -= co[i] * P3[6 - i]; sum += co[i]; }
    co[7] = (3 - (sum % 3)) % 3;
    for (let m = 0; m < 18; m++) { apply(m); t[v * 18 + m] = twistOf(); apply(INV[m]); }
  }
  return t;
}
function buildFlipMove() {
  const t = new Int16Array(2048 * 18);
  for (let v = 0; v < 2048; v++) {
    let rem = v; let sum = 0;
    setSolved();
    for (let i = 0; i < 11; i++) { eo[i] = (rem / P2[10 - i]) | 0; rem -= eo[i] * P2[10 - i]; sum += eo[i]; }
    eo[11] = sum % 2;
    for (let m = 0; m < 18; m++) { apply(m); t[v * 18 + m] = flipOf(); apply(INV[m]); }
  }
  return t;
}
function buildSliceMove() {
  const t = new Int16Array(495 * 18);
  for (let v = 0; v < 495; v++) {
    const pos = sliceDecode(v);
    setSolved();
    let s = 0; let u = 0;
    for (let i = 0; i < 12; i++) ep[i] = pos.includes(i) ? 8 + (s++) : (u++);
    for (let m = 0; m < 18; m++) { apply(m); t[v * 18 + m] = sliceOf(); apply(INV[m]); }
  }
  return t;
}
// Phase-2 moves (U,D quarter/half + R2,L2,F2,B2): indices into MOVES.
const P2MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
function buildCornerPermMove2() {
  const t = new Int32Array(40320 * 10);
  for (let v = 0; v < 40320; v++) {
    const p = permDecode(v, 8);
    setSolved();
    for (let i = 0; i < 8; i++) cp[i] = p[i];
    for (let k = 0; k < 10; k++) { apply(P2MOVES[k]); t[v * 10 + k] = cornerPermOf(); apply(INV[P2MOVES[k]]); }
  }
  return t;
}
function buildUdEdgePermMove2() {
  const t = new Int32Array(40320 * 10);
  for (let v = 0; v < 40320; v++) {
    const p = permDecode(v, 8);
    setSolved();
    for (let i = 0; i < 8; i++) ep[i] = p[i];
    for (let k = 0; k < 10; k++) { apply(P2MOVES[k]); t[v * 10 + k] = udEdgePermOf(); apply(INV[P2MOVES[k]]); }
  }
  return t;
}
function buildSlicePermMove2() {
  const t = new Int8Array(24 * 10);
  for (let v = 0; v < 24; v++) {
    const p = permDecode(v, 4);
    setSolved();
    for (let i = 0; i < 4; i++) ep[8 + i] = 8 + p[i];
    for (let k = 0; k < 10; k++) { apply(P2MOVES[k]); t[v * 10 + k] = slicePermOf(); apply(INV[P2MOVES[k]]); }
  }
  return t;
}

// ------------------------------------------------------------ pruning tables
// Generic BFS over a pair coordinate (a in [0,sizeA), b in [0,sizeB)),
// index = a*sizeB + b, child via move tables tabA/tabB (row-major, nMoves each).
function bfsPair(sizeA, sizeB, tabA, tabB, nMoves, originA, originB) {
  const size = sizeA * sizeB;
  const prun = new Int8Array(size).fill(-1);
  const queue = new Int32Array(size);
  const origin = (originA || 0) * sizeB + (originB || 0);
  prun[origin] = 0;
  queue[0] = origin;
  let qh = 0; let qt = 1;
  while (qh < qt) {
    const s = queue[qh++];
    const d = prun[s] + 1;
    const a = (s / sizeB) | 0;
    const b = s - a * sizeB;
    const ra = a * nMoves; const rb = b * nMoves;
    for (let m = 0; m < nMoves; m++) {
      const ns = tabA[ra + m] * sizeB + tabB[rb + m];
      if (prun[ns] < 0) { prun[ns] = d; queue[qt++] = ns; }
    }
  }
  return prun;
}
// ------------------------------------------------------------------- search
let TF; let ST; let SF; let SLICE_P; let CPS; let EPS; // pruning tables
let nodes = 0; let nodeCap = 0; let aborted = false; let p2abort = false;
const path1 = new Array(24);
const path2 = new Array(24);
let foundDepth2 = 0;
const P2CAP = 20000; // max nodes spent on one phase-2 attempt

function opp(f, g) { return (f === 0 && g === 3) || (f === 3 && g === 0) || (f === 1 && g === 4) || (f === 4 && g === 1) || (f === 2 && g === 5) || (f === 5 && g === 2); }

function search2(depth, limit, lastFace, cpI, epI, spI) {
  const h = Math.max(CPS[cpI * 24 + spI], EPS[epI * 24 + spI]);
  if (depth + h > limit) return false;
  if (h === 0) { foundDepth2 = depth; return true; }
  if (++nodes > nodeCap) { aborted = true; return false; }
  // Per-call cap is enforced by the caller through p2nodes; here use a shared
  // counter reset at each top-level phase-2 call (see tryPhase2).
  if (++p2nodes > P2CAP) { p2abort = true; return false; }
  for (let k = 0; k < 10; k++) {
    const m = P2MOVES[k];
    const f = (m / 3) | 0;
    if (f === lastFace) continue;
    if (lastFace >= 0 && opp(f, lastFace) && f < lastFace) continue;
    path2[depth] = m;
    if (search2(depth + 1, limit, f, CPM2[cpI * 10 + k], EPM2[epI * 10 + k], SPM2[spI * 10 + k])) return true;
    if (aborted || p2abort) return false;
  }
  return false;
}
let p2nodes = 0;
let CPM2; let EPM2; let SPM2;

// Incumbent solution for the cube being solved (global so the search can
// tighten its bounds as it improves). bestLen = 23 means "accept <= 22".
let bestLen = 23;
let bestSol = null;
// The parsed cube's corner/edge permutations, saved for replay: search1 does
// not maintain cubie arrays (only coordinates), so at a G1 node the phase-2
// coordinates are rebuilt by replaying path1 from here.
let cp0 = null;
let ep0 = null;
function tryPhase2(depth, cpI, epI, spI) {
  const h2 = Math.max(CPS[cpI * 24 + spI], EPS[epI * 24 + spI]);
  const maxD2 = bestLen - 1 - depth;
  if (h2 > maxD2) return false;
  // Iterative deepening: the first depth that succeeds gives the shortest
  // phase-2 for this G1 state. A plain DFS would dive to maxD2 first and
  // burn the budget before ever trying the short solution.
  for (let d2 = h2; d2 <= maxD2; d2++) {
    p2nodes = 0; p2abort = false;
    if (search2(0, d2, -1, cpI, epI, spI)) {
      const sol = [];
      for (let i = 0; i < depth; i++) sol.push(path1[i]);
      for (let i = 0; i < foundDepth2; i++) sol.push(path2[i]);
      bestLen = sol.length;
      bestSol = sol;
      return true;
    }
    if (aborted) return false;
    if (p2abort) return false; // deeper depths only cost more from here
  }
  return false;
}

function search1(depth, d1, lastFace, tw, fl, sl) {
  const h = Math.max(TF[tw * 2048 + fl], ST[sl * 2187 + tw], SF[sl * 2048 + fl]);
  // Phase-1 depth is bounded by d1 on its own, and by the incumbent: only a
  // total under bestLen is worth finding. Without the d1 bound the DFS dives
  // to the total limit and only meets G1 states too deep for any phase-2.
  if (depth + h > Math.min(d1, bestLen - 1)) return false;
  if (h === 0) {
    foundDepth1 = depth;
    // Rebuild the phase-2 coordinates by replaying the phase-1 path from the
    // parsed cube (search1 maintains coordinates only, not cubie arrays).
    cp.set(cp0); ep.set(ep0);
    for (let i = 0; i < depth; i++) applySearch(path1[i]);
    if (tryPhase2(depth, cornerPermOf(), udEdgePermOf(), slicePermOf())) return true;
    if (aborted) return false;
  }
  if (depth === d1) return false;
  if (++nodes > nodeCap) { aborted = true; return false; }
  for (let m = 0; m < 18; m++) {
    const f = (m / 3) | 0;
    if (f === lastFace) continue;
    if (lastFace >= 0 && opp(f, lastFace) && f < lastFace) continue;
    const ntw = TWM[tw * 18 + m]; const nfl = FLM[fl * 18 + m]; const nsl = SLM[sl * 18 + m];
    path1[depth] = m;
    if (search1(depth + 1, d1, f, ntw, nfl, nsl)) return true;
    if (aborted) return false;
  }
  return false;
}
let TWM; let FLM; let SLM;

let foundDepth1 = 0;

// solveOne: iterative deepening on phase-1 depth d1, with a single incumbent
// best. Each d1 run looks only for totals under bestLen, so every G1 node is
// visited once per d1 (not once per total length) and phase 2 always targets
// beating the incumbent. Budgets are fixed node counts per cube, so runs are
// deterministic. Phase-1 depth rarely exceeds 13.
const TOTAL_BUDGET = 2600000;
function solveOne(facelets) {
  if (!faceletToCubie(facelets)) return null;
  if (twistOf() === 0 && flipOf() === 0 && sliceOf() === 0 &&
      cornerPermOf() === 0 && udEdgePermOf() === 0 && slicePermOf() === 0) return [];
  const tw = twistOf(); const fl = flipOf(); const sl = sliceOf();
  cp0 = cp.slice(); ep0 = ep.slice();
  const h1root = Math.max(TF[tw * 2048 + fl], ST[sl * 2187 + tw], SF[sl * 2048 + fl]);
  nodes = 0;
  bestLen = 23;
  bestSol = null;
  // Per-d1 caps by ABSOLUTE phase-1 depth (measured on the practice set):
  // shallow runs exhaust far under their caps; d1=13 needs ~1.2M nodes to
  // exhaust and is where the last improvements are found; d1=14 rarely adds
  // anything beyond d1=13, so it gets a small cap.
  const capFor = (d1) => d1 <= 10 ? 220000 : d1 === 11 ? 320000 : d1 === 12 ? 600000 : d1 === 13 ? 2200000 : 500000;
  for (let d1 = h1root; d1 <= 14; d1++) {
    if (nodes >= TOTAL_BUDGET) break;
    if (bestLen <= 17) break;
    const cap = Math.min(capFor(d1), TOTAL_BUDGET - nodes);
    nodeCap = nodes + cap;
    aborted = false;
    search1(0, d1, -1, tw, fl, sl);
  }
  // Last resort: if nothing found (essentially never), allow a longer total.
  if (!bestSol && nodes < TOTAL_BUDGET + 500000) {
    bestLen = 25;
    nodeCap = nodes + 500000;
    aborted = false;
    search1(0, 15, -1, tw, fl, sl);
  }
  return bestSol;
}

// ---------------------------------------------------------------------- main
function main() {
  // The slice combination index of the solved cube (positions [8,9,10,11]
  // rank as 8+36+120+330 = 494); the pair BFS must start there, not at 0.
  setSolved();
  const sliceSolved = sliceOf();
  // Coordinate move tables.
  TWM = buildTwistMove();
  FLM = buildFlipMove();
  SLM = buildSliceMove();
  CPM2 = buildCornerPermMove2();
  EPM2 = buildUdEdgePermMove2();
  SPM2 = buildSlicePermMove2();
  // Pruning tables (BFS from solved; deterministic).
  TF = bfsPair(2187, 2048, TWM, FLM, 18, 0, 0);
  ST = bfsPair(495, 2187, SLM, TWM, 18, sliceSolved, 0);
  SF = bfsPair(495, 2048, SLM, FLM, 18, sliceSolved, 0);
  CPS = bfsPair(40320, 24, CPM2, SPM2, 10, 0, 0);
  EPS = bfsPair(40320, 24, EPM2, SPM2, 10, 0, 0);

  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  for (const id of readdirSync(I).sort()) {
    const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
    const sol = solveOne(facelets);
    mkdirSync(join(O, id), { recursive: true });
    const text = sol ? sol.map((m) => MOVE_NAMES[m]).join(' ') : '';
    writeFileSync(join(O, id, 'solution.txt'), text + '\n');
    process.stderr.write(id + ': ' + (sol ? sol.length + ' moves' : 'FAIL') + '\n');
  }
}
main();
