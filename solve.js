// Fast Myers — an exact, fast reimplementation of makefun-diff 1.0.0's
// line diff, written from the RULES prose (see DESIGN.md in the bounty dir).
//
// The work is cheaper, the answer is identical: every distinct line is
// interned once to a small integer id, the common prefix/suffix is trimmed,
// then Myers's greedy search runs on flat Int32Array rows (one row per edit
// distance d, no per-step allocation), the path is backtracked to edit runs,
// and the makefun-diff/1 patch is rendered. Deletion wins ties, no move
// past either text's end, no edge-diagonal pruning — the reference's rule,
// exactly.
//
// `run(input)` takes `{ old: string, new: string }` and returns the patch
// as one string.

const KEEP = 0;
const DEL = 1;
const INS = 2;

// Cut a text into lines after every '\n' (the only separator; a '\r' stays
// part of its line) and intern each distinct line to an integer id shared
// by both texts. A last line with no '\n' is a line too; the empty text has
// no lines; "\n" has one empty line. Returns the text's ids as an
// Int32Array, grown as needed; `byId[id]` holds the line text for output.
function internLines(text, intern, byId) {
  let cap = 1024;
  let ids = new Int32Array(cap);
  let n = 0;
  let start = 0;
  const len = text.length;
  while (start < len) {
    const nl = text.indexOf('\n', start);
    const end = nl === -1 ? len : nl + 1;
    const line = text.slice(start, end);
    let id = intern.get(line);
    if (id === undefined) {
      id = byId.length;
      intern.set(line, id);
      byId.push(line);
    }
    if (n === cap) {
      cap += cap;
      const bigger = new Int32Array(cap);
      bigger.set(ids);
      ids = bigger;
    }
    ids[n] = id;
    n++;
    start = end;
  }
  return ids.subarray(0, n);
}

// Myers's greedy search on the middle slices `a` and `b` (id arrays).
// Returns the middle's edit runs [{ kind, count }] in order, kinds KEEP /
// DELETE / INSERT. `rows[d]` is an Int32Array(2d + 1) indexed by k + d
// holding, for every live diagonal k, the furthest x reached after d edits
// plus its snake; dead diagonals hold -1.
function diffMiddle(a, b) {
  const N = a.length;
  const M = b.length;
  const rows = [];
  // d = 0: the snake from (0, 0).
  let x = 0;
  while (x < N && x < M && a[x] === b[x]) x++;
  const first = new Int32Array(1);
  first[0] = x;
  rows.push(first);
  if (x === N && x === M) {
    return x > 0 ? [{ kind: KEEP, count: x }] : [];
  }
  let D = 0;
  let kFinal = 0;
  for (let d = 1; ; d++) {
    const prev = rows[d - 1];
    const row = new Int32Array(2 * d + 1).fill(-1);
    let done = false;
    // Ascending k: termination returns the FIRST k that reaches the end.
    for (let k = -d; k <= d; k += 2) {
      // Deletion: one old line past the (d-1)-point on diagonal k-1.
      let xDel = -1;
      let delOk = false;
      const di = k + d - 2;
      if (di >= 0 && di < prev.length) {
        const xp = prev[di];
        if (xp >= 0 && xp < N) {
          delOk = true;
          xDel = xp + 1;
        }
      }
      // Insertion: one new line past the (d-1)-point on diagonal k+1.
      let xIns = -1;
      let insOk = false;
      const ii = k + d;
      if (ii >= 0 && ii < prev.length) {
        const xp = prev[ii];
        if (xp >= 0 && xp - (k + 1) < M) {
          insOk = true;
          xIns = xp;
        }
      }
      if (!delOk && !insOk) continue;
      // Deletion wins ties — the makefun-diff tie-break.
      const xMove = delOk && (!insOk || xDel >= xIns) ? xDel : xIns;
      let y = xMove - k;
      let xm = xMove;
      while (xm < N && y < M && a[xm] === b[y]) {
        xm++;
        y++;
      }
      row[k + d] = xm;
      if (xm === N && y === M) {
        D = d;
        kFinal = k;
        done = true;
        break;
      }
    }
    rows.push(row);
    if (done) break;
  }
  // Backtrack from (D, kFinal): re-derive each step's choice from rows[d-1]
  // with the same guards and the same >= tie-break, so it is exact.
  const steps = [];
  let cx = N;
  let k = kFinal;
  for (let d = D; d >= 1; d--) {
    const prev = rows[d - 1];
    let xDel = -1;
    let delOk = false;
    const di = k + d - 2;
    if (di >= 0 && di < prev.length) {
      const xp = prev[di];
      if (xp >= 0 && xp < N) {
        delOk = true;
        xDel = xp + 1;
      }
    }
    let xIns = -1;
    let insOk = false;
    const ii = k + d;
    if (ii >= 0 && ii < prev.length) {
      const xp = prev[ii];
      if (xp >= 0 && xp - (k + 1) < M) {
        insOk = true;
        xIns = xp;
      }
    }
    if (!delOk && !insOk) throw new Error('diff: backtrack found no predecessor');
    let xMove;
    let cxNext;
    let kind;
    if (delOk && (!insOk || xDel >= xIns)) {
      xMove = xDel;
      kind = DEL;
      cxNext = xDel - 1;
      k = k - 1;
    } else {
      xMove = xIns;
      kind = INS;
      cxNext = xIns;
      k = k + 1;
    }
    const s = cx - xMove;
    if (s > 0) steps.push({ kind: KEEP, count: s });
    steps.push({ kind, count: 1 });
    cx = cxNext;
  }
  const head = rows[0][0];
  if (head > 0) steps.push({ kind: KEEP, count: head });
  steps.reverse();
  const runs = [];
  for (const st of steps) {
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === st.kind) last.count += st.count;
    else runs.push({ kind: st.kind, count: st.count });
  }
  return runs;
}

// Render the makefun-diff/1 patch for the full runs. `a`/`b` are the texts'
// id arrays and `byId` maps ids back to line text.
function renderPatch(a, b, byId, n, m, runs) {
  let deleted = 0;
  let inserted = 0;
  const changes = [];
  let o = 0;
  let p = 0;
  let cur = null;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      cur = null;
    } else if (r.kind === DEL) {
      if (cur !== null && cur.o + cur.dels === o && cur.p + cur.ins === p) {
        cur.dels += r.count;
      } else {
        cur = { o, p, dels: r.count, ins: 0 };
        changes.push(cur);
      }
      o += r.count;
      deleted += r.count;
    } else {
      if (cur !== null && cur.o + cur.dels === o && cur.p + cur.ins === p) {
        cur.ins += r.count;
      } else {
        cur = { o, p, dels: 0, ins: r.count };
        changes.push(cur);
      }
      p += r.count;
      inserted += r.count;
    }
  }
  // Hunks: change runs at most 2 * 3 = 6 kept lines apart share one hunk.
  const hunks = [];
  for (const c of changes) {
    const lastHunk = hunks[hunks.length - 1];
    if (lastHunk !== undefined) {
      const lastC = lastHunk[lastHunk.length - 1];
      if (c.o - (lastC.o + lastC.dels) <= 6) {
        lastHunk.push(c);
        continue;
      }
    }
    hunks.push([c]);
  }
  const out = [];
  out.push(
    `makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`,
  );
  // One line: the operator and the line are separate join segments; the
  // join at the end is the only concatenation. A line with no trailing
  // newline gets one added plus a `%` line.
  const emit = (op, line) => {
    if (line.endsWith('\n')) out.push(op, line);
    else out.push(op, line, '\n%\n');
  };
  for (const hunk of hunks) {
    const first = hunk[0];
    const last = hunk[hunk.length - 1];
    const oldStart = Math.max(0, first.o - 3);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(3, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let curO = oldStart;
    let curP = newStart;
    for (const c of hunk) {
      while (curO < c.o) {
        emit('=', byId[a[curO]]);
        curO++;
        curP++;
      }
      for (let i = 0; i < c.dels; i++) {
        emit('-', byId[a[curO]]);
        curO++;
      }
      for (let i = 0; i < c.ins; i++) {
        emit('+', byId[b[curP]]);
        curP++;
      }
    }
    while (curO < oldEnd) {
      emit('=', byId[a[curO]]);
      curO++;
      curP++;
    }
  }
  return out.join('');
}

export function run(input) {
  if (
    input === null ||
    typeof input !== 'object' ||
    typeof input.old !== 'string' ||
    typeof input.new !== 'string'
  ) {
    throw new TypeError('run(input) needs { old: string, new: string }');
  }
  const intern = new Map();
  const byId = [];
  const a = internLines(input.old, intern, byId);
  const b = internLines(input.new, intern, byId);
  const n = a.length;
  const m = b.length;
  // Longest common prefix, then longest common suffix of what is left.
  let prefix = 0;
  const minLen = n < m ? n : m;
  while (prefix < minLen && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < minLen - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  const mid = diffMiddle(a.subarray(prefix, n - suffix), b.subarray(prefix, m - suffix));
  // Full runs: [KEEP prefix] + middle + [KEEP suffix], merged.
  const runs = [];
  const pushRun = (kind, count) => {
    if (count <= 0) return;
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === kind) last.count += count;
    else runs.push({ kind, count });
  };
  pushRun(KEEP, prefix);
  for (const r of mid) pushRun(r.kind, r.count);
  pushRun(KEEP, suffix);
  return renderPatch(a, b, byId, n, m, runs);
}
