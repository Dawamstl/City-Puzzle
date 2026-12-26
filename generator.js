// Seeded PRNG (Mulberry32) + Fast unique-solution puzzle generator for Daily & Free Play

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomValidSolution(n, rng) {
  const cols = Array.from({ length: n }, (_, i) => i);
  for (let attempt = 0; attempt < 3000; attempt++) {
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [cols[i], cols[j]] = [cols[j], cols[i]];
    }
    let ok = true;
    for (let r = 0; r < n - 1; r++) {
      if (Math.abs(cols[r] - cols[r + 1]) <= 1) {
        ok = false;
        break;
      }
    }
    if (ok) return cols;
  }
  return null;
}

function growRegions(n, solCols, rng) {
  const grid = Array.from({ length: n }, () => Array(n).fill(-1));
  const regions = Array.from({ length: n }, () => []);
  for (let r = 0; r < n; r++) {
    const c = solCols[r];
    grid[r][c] = r;
    regions[r].push([r, c]);
  }

  let unassigned = n * n - n;
  const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];

  while (unassigned > 0) {
    const candidates = [];
    let totalW = 0;

    for (let rid = 0; rid < n; rid++) {
      const seen = new Set();
      const frontier = [];
      for (const [r, c] of regions[rid]) {
        for (const [dr, dc] of dirs) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr >= 0 && nr < n && nc >= 0 && nc < n && grid[nr][nc] === -1) {
            const key = nr * n + nc;
            if (!seen.has(key)) {
              seen.add(key);
              frontier.push([nr, nc]);
            }
          }
        }
      }
      if (frontier.length > 0) {
        const w = 1 / Math.pow(regions[rid].length, 1.3);
        totalW += w;
        candidates.push({ rid, frontier, w });
      }
    }

    let pick = rng() * totalW;
    let chosen = candidates[candidates.length - 1];
    for (const cand of candidates) {
      pick -= cand.w;
      if (pick <= 0) {
        chosen = cand;
        break;
      }
    }

    const [nr, nc] = chosen.frontier[Math.floor(rng() * chosen.frontier.length)];
    grid[nr][nc] = chosen.rid;
    regions[chosen.rid].push([nr, nc]);
    unassigned--;
  }

  // Shuffle region IDs for color variety
  const perm = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [perm[i], perm[j]] = [perm[j], perm[i]];
  }
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      grid[r][c] = perm[grid[r][c]];
    }
  }
  return grid;
}

function regionIsContiguous(grid, rid) {
  const n = grid.length;
  const cells = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (grid[r][c] === rid) cells.push([r, c]);
    }
  }
  if (cells.length === 0) return false;
  const cellSet = new Set(cells.map(([r, c]) => r * n + c));
  const seen = new Set([cells[0][0] * n + cells[0][1]]);
  const stack = [cells[0]];
  const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];

  while (stack.length > 0) {
    const [r, c] = stack.pop();
    for (const [dr, dc] of dirs) {
      const nr = r + dr;
      const nc = c + dc;
      const key = nr * n + nc;
      if (nr >= 0 && nr < n && nc >= 0 && nc < n && cellSet.has(key) && !seen.has(key)) {
        seen.add(key);
        stack.push([nr, nc]);
      }
    }
  }
  return seen.size === cells.length;
}

export function countSolutions(grid, limit = 2) {
  const n = grid.length;
  const regCells = Array.from({ length: n }, () => []);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      regCells[grid[r][c]].push([r, c]);
    }
  }
  const order = Array.from({ length: n }, (_, i) => i).sort(
    (a, b) => regCells[a].length - regCells[b].length
  );

  const usedR = new Uint8Array(n);
  const usedC = new Uint8Array(n);
  const placed = [];
  const solutions = [];

  function backtrack(idx) {
    if (solutions.length >= limit) return;
    if (idx === n) {
      solutions.push(placed.slice());
      return;
    }
    const cells = regCells[order[idx]];
    for (let i = 0; i < cells.length; i++) {
      const [r, c] = cells[i];
      if (usedR[r] || usedC[c]) continue;
      let touch = false;
      for (let j = 0; j < placed.length; j++) {
        const [pr, pc] = placed[j];
        if (Math.abs(pr - r) <= 1 && Math.abs(pc - c) <= 1) {
          touch = true;
          break;
        }
      }
      if (touch) continue;
      usedR[r] = 1;
      usedC[c] = 1;
      placed.push([r, c]);
      backtrack(idx + 1);
      placed.pop();
      usedR[r] = 0;
      usedC[c] = 0;
    }
  }

  backtrack(0);
  return { count: solutions.length, solutions };
}

export function generatePuzzle(size = 6, seed = Date.now()) {
  const rng = mulberry32(seed);
  const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];

  for (let attempt = 0; attempt < 250; attempt++) {
    const solCols = randomValidSolution(size, rng);
    if (!solCols) continue;
    const solSet = new Set(solCols.map((c, r) => r * size + c));
    const grid = growRegions(size, solCols, rng);

    for (let step = 0; step < 35; step++) {
      const { count, solutions } = countSolutions(grid, 2);
      if (count === 1) {
        const counts = new Array(size).fill(0);
        for (let r = 0; r < size; r++) {
          for (let c = 0; c < size; c++) {
            counts[grid[r][c]]++;
          }
        }
        if (Math.min(...counts) >= 2 && Math.max(...counts) <= size * 2 + 4) {
          const sol = solutions[0].slice().sort((a, b) => a[0] - b[0]);
          return { grid, solution: sol };
        }
        break;
      }
      if (count === 0) break;

      const s0Matches = solutions[0].every(([r, c]) => solSet.has(r * size + c));
      const alt = s0Matches ? solutions[1] : solutions[0];
      const diffCells = alt.filter(([r, c]) => !solSet.has(r * size + c));
      for (let i = diffCells.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [diffCells[i], diffCells[j]] = [diffCells[j], diffCells[i]];
      }

      let changed = false;
      for (const [r, c] of diffCells) {
        const oldRid = grid[r][c];
        const neighborRids = [];
        for (const [dr, dc] of dirs) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr >= 0 && nr < size && nc >= 0 && nc < size) {
            const nid = grid[nr][nc];
            if (nid !== oldRid && !neighborRids.includes(nid)) {
              neighborRids.push(nid);
            }
          }
        }
        for (let i = neighborRids.length - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1));
          [neighborRids[i], neighborRids[j]] = [neighborRids[j], neighborRids[i]];
        }
        for (const newRid of neighborRids) {
          grid[r][c] = newRid;
          let oldCnt = 0;
          for (let rr = 0; rr < size; rr++) {
            for (let cc = 0; cc < size; cc++) {
              if (grid[rr][cc] === oldRid) oldCnt++;
            }
          }
          if (oldCnt >= 2 && regionIsContiguous(grid, oldRid)) {
            changed = true;
            break;
          }
          grid[r][c] = oldRid;
        }
        if (changed) break;
      }
      if (!changed) break;
    }
  }
  return null;
}

export function getDailyPuzzle() {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const d = now.getDate();
  const dateKey = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const seed = y * 10000 + m * 100 + d;
  const size = now.getDay() === 0 || now.getDay() === 6 ? 7 : 6;
  const generated = generatePuzzle(size, seed * 7919);

  return {
    id: `daily-${dateKey}`,
    isDaily: true,
    dateKey,
    name: 'Tages-Etappe',
    country: `${String(d).padStart(2, '0')}.${String(m).padStart(2, '0')}.${y}`,
    code: 'TAG',
    emoji: '🧭',
    difficulty: size === 7 ? 'Knifflig' : 'Entspannt',
    size,
    fact: 'Jeden Tag wartet eine frische Europa-Etappe auf dich – ganz entspannt, ohne Zeitdruck.',
    grid: generated.grid,
    solution: generated.solution,
  };
}
