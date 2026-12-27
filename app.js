import { CITY_PUZZLES } from './puzzles.js';
import { generatePuzzle, getDailyPuzzle } from './generator.js';

const STORAGE_KEY = 'checkin_europa_v1';

// Soft, distinct, harmonious travel-map palette (light & dark handled via CSS vars)
const REGION_CLASS_PREFIX = 'reg-';
const FALLBACK_DISTRICTS = [
  'Altstadt',
  'Parkviertel',
  'Flussufer',
  'Marktplatz',
  'Kultur',
  'Hafen',
  'Garten',
  'Allee',
  'Bahnhof',
];

const defaultState = {
  solved: {},        // { [puzzleId]: { solvedAt: isoString } }
  inProgress: {},    // { [puzzleId]: board2D }
  autoX: true,
  sound: true,
  darkMode: false,
  seenRules: false,
};

let saved = loadSaved();
let currentPuzzle = null;
let board = [];          // 0 = empty, 1 = manual X, 2 = pin
let history = [];        // undo stack of deep-copied boards
let hintCell = null;     // { r, c, type: 'good' | 'warn' }
let hintMessage = '';
let isSolvedNow = false;
let dailyPuzzleCache = null;

// Drag-to-paint state (for effortless 1-finger thumb swiping)
let pointerActive = false;
let pointerId = null;
let startCell = null;
let dragMode = null;     // null | 'paint-x' | 'erase-x'
let hasDragged = false;
let lastDraggedKey = null;
let dragSnapshotPushed = false;

// AudioContext (created lazily on first tap)
let audioCtx = null;

function loadSaved() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(defaultState);
    const parsed = JSON.parse(raw);
    return { ...structuredClone(defaultState), ...parsed };
  } catch {
    return structuredClone(defaultState);
  }
}

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
  } catch {
    // Ignore storage quota errors
  }
}

function playTone(type) {
  if (!saved.sound) return;
  try {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      audioCtx = new AC();
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const now = audioCtx.currentTime;

    if (type === 'x') {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(240, now + 0.045);
      gain.gain.setValueAtTime(0.05, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.05);
    } else if (type === 'pin') {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(480, now);
      osc.frequency.exponentialRampToValueAtTime(640, now + 0.075);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.095);
    } else if (type === 'clear') {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(260, now);
      osc.frequency.exponentialRampToValueAtTime(190, now + 0.04);
      gain.gain.setValueAtTime(0.04, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.05);
    } else if (type === 'win') {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, idx) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'triangle';
        const t = now + idx * 0.085;
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.09, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
        osc.connect(gain).connect(audioCtx.destination);
        osc.start(t);
        osc.stop(t + 0.36);
      });
    }
  } catch {
    // Ignore audio errors
  }
}

// DOM refs
const $ = (id) => document.getElementById(id);

const viewPassport = $('view-passport');
const viewGame = $('view-game');
const passportGrid = $('passport-grid');
const progressText = $('progress-text');
const progressBarFill = $('progress-bar-fill');
const dailyCardBtn = $('daily-card-btn');
const dailyCardMeta = $('daily-card-meta');
const dailyCardBadge = $('daily-card-badge');

const gameCityTitle = $('game-city-title');
const gameCitySub = $('game-city-sub');
const statusPill = $('status-pill');
const boardEl = $('board');
const mapColsEl = $('map-cols');
const mapRowsEl = $('map-rows');

const btnBack = $('btn-back');
const btnUndo = $('btn-undo');
const btnHint = $('btn-hint');
const btnAutoX = $('btn-autox');
const btnReset = $('btn-reset');
const btnRulesHome = $('btn-rules-home');
const btnRulesGame = $('btn-rules-game');
const btnThemeHome = $('btn-theme-home');
const btnSoundGame = $('btn-sound-game');

const modalRules = $('modal-rules');
const btnCloseRules = $('btn-close-rules');
const modalWin = $('modal-win');
const winStampCode = $('win-stamp-code');
const winStampCity = $('win-stamp-city');
const winCityTitle = $('win-city-title');
const winFact = $('win-fact');
const btnNextCity = $('btn-next-city');
const btnWinPassport = $('btn-win-passport');

function applyTheme() {
  document.documentElement.dataset.theme = saved.darkMode ? 'dark' : 'light';
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', saved.darkMode ? '#1c1917' : '#faf6f0');
  }
  btnThemeHome.textContent = saved.darkMode ? '☀️' : '🌙';
  btnThemeHome.setAttribute('aria-label', saved.darkMode ? 'Tag-Modus' : 'Abend-Modus');
}

function updateSoundButton() {
  btnSoundGame.textContent = saved.sound ? '🔊' : '🔇';
  btnSoundGame.setAttribute('aria-label', saved.sound ? 'Ton aus' : 'Ton an');
}

function updateAutoXButton() {
  btnAutoX.classList.toggle('active', saved.autoX);
  btnAutoX.setAttribute('aria-pressed', String(saved.autoX));
}

function getDaily() {
  if (!dailyPuzzleCache) {
    dailyPuzzleCache = getDailyPuzzle();
  }
  return dailyPuzzleCache;
}

function renderPassport() {
  const solvedCount = CITY_PUZZLES.filter((c) => saved.solved[c.id]).length;
  progressText.textContent = `${solvedCount} / ${CITY_PUZZLES.length} Stempel`;
  progressBarFill.style.width = `${(solvedCount / CITY_PUZZLES.length) * 100}%`;

  // Daily card
  const daily = getDaily();
  const dailySolved = Boolean(saved.solved[daily.id]);
  dailyCardMeta.textContent = `${daily.country} · ${daily.size}×${daily.size} · ${daily.difficulty}`;
  dailyCardBadge.textContent = dailySolved ? 'GESTEMPELT ✓' : 'HEUTE';
  dailyCardBadge.classList.toggle('stamped', dailySolved);

  // Cities grid
  passportGrid.innerHTML = '';
  CITY_PUZZLES.forEach((city, index) => {
    const isDone = Boolean(saved.solved[city.id]);
    const hasProgress = !isDone && Boolean(saved.inProgress[city.id]);

    const card = document.createElement('button');
    card.type = 'button';
    card.className = `city-card${isDone ? ' is-solved' : ''}`;
    card.innerHTML = `
      <div class="city-card-top">
        <span class="city-emoji" aria-hidden="true">${city.emoji}</span>
        <span class="city-size">${city.size}×${city.size}</span>
      </div>
      <div class="city-name">${city.name}</div>
      <div class="city-country">${city.country}</div>
      <div class="city-card-bottom">
        <span class="city-diff">${city.difficulty}</span>
        ${
          isDone
            ? `<span class="mini-stamp">${city.code} ✓</span>`
            : hasProgress
            ? `<span class="mini-progress">Läuft…</span>`
            : `<span class="mini-num">#${index + 1}</span>`
        }
      </div>
    `;
    card.addEventListener('click', () => openPuzzle(city));
    passportGrid.appendChild(card);
  });
}

function showPassport() {
  viewGame.classList.add('hidden');
  viewPassport.classList.remove('hidden');
  modalWin.classList.add('hidden');
  renderPassport();
}

function cloneBoard(b) {
  return b.map((row) => row.slice());
}

function createEmptyBoard(n) {
  return Array.from({ length: n }, () => Array(n).fill(0));
}

function openPuzzle(puzzle) {
  currentPuzzle = puzzle;
  const n = puzzle.size;
  isSolvedNow = false;
  hintCell = null;
  hintMessage = '';
  history = [];

  // Restore saved in-progress board for city/daily puzzles if valid
  const stored = !puzzle.isRandom && saved.inProgress[puzzle.id];
  if (stored && stored.length === n && stored[0].length === n) {
    board = cloneBoard(stored);
  } else {
    board = createEmptyBoard(n);
  }

  gameCityTitle.textContent = `${puzzle.emoji} ${puzzle.name}`;
  gameCitySub.textContent = `${puzzle.country} · ${n}×${n} · ${puzzle.difficulty}`;

  viewPassport.classList.add('hidden');
  viewGame.classList.remove('hidden');
  modalWin.classList.add('hidden');

  updateAutoXButton();
  updateSoundButton();
  buildBoardDOM();
  renderBoard();

  if (!saved.seenRules) {
    saved.seenRules = true;
    persist();
    openRulesModal();
  }
}

function buildBoardDOM() {
  const n = currentPuzzle.size;
  const grid = currentPuzzle.grid;
  boardEl.innerHTML = '';
  boardEl.style.setProperty('--grid-size', n);
  boardEl.dataset.size = String(n);

  // Render map coordinates (A..I across top, 1..9 down left)
  const letters = 'ABCDEFGHI';
  mapColsEl.innerHTML = '';
  mapColsEl.style.setProperty('--grid-size', n);
  for (let c = 0; c < n; c++) {
    const span = document.createElement('span');
    span.textContent = letters[c] || String(c + 1);
    mapColsEl.appendChild(span);
  }

  mapRowsEl.innerHTML = '';
  mapRowsEl.style.setProperty('--grid-size', n);
  for (let r = 0; r < n; r++) {
    const span = document.createElement('span');
    span.textContent = String(r + 1);
    mapRowsEl.appendChild(span);
  }

  // Pick one clean anchor cell per district for its real neighborhood name
  const districts = currentPuzzle.districts || FALLBACK_DISTRICTS;
  const labelAnchors = new Map(); // "r,c" -> { name, span2 }
  for (let rid = 0; rid < n; rid++) {
    let best = null;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (grid[r][c] !== rid) continue;
        const hasRight = c + 1 < n && grid[r][c + 1] === rid;
        if (!best || (hasRight && !best.span2)) {
          best = { r, c, span2: hasRight };
          if (hasRight) break;
        }
      }
      if (best && best.span2) break;
    }
    if (best) {
      labelAnchors.set(`${best.r},${best.c}`, {
        name: districts[rid] || FALLBACK_DISTRICTS[rid % FALLBACK_DISTRICTS.length],
        span2: best.span2,
      });
    }
  }

  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const reg = grid[r][c];
      const cell = document.createElement('div');
      cell.className = `cell ${REGION_CLASS_PREFIX}${reg % 9}`;
      cell.dataset.r = String(r);
      cell.dataset.c = String(c);

      // Cream city-road borders strictly between different interior districts
      if (r > 0 && grid[r - 1][c] !== reg) cell.classList.add('b-top');
      if (r < n - 1 && grid[r + 1][c] !== reg) cell.classList.add('b-bottom');
      if (c > 0 && grid[r][c - 1] !== reg) cell.classList.add('b-left');
      if (c < n - 1 && grid[r][c + 1] !== reg) cell.classList.add('b-right');

      const anchor = labelAnchors.get(`${r},${c}`);
      if (anchor) {
        const lbl = document.createElement('span');
        lbl.className = `district-label${anchor.span2 ? ' span-2' : ''}`;
        lbl.textContent = anchor.name;
        cell.appendChild(lbl);
      }

      const markSlot = document.createElement('span');
      markSlot.className = 'mark-slot';
      cell.appendChild(markSlot);

      boardEl.appendChild(cell);
    }
  }
}

function analyzeBoard() {
  const n = currentPuzzle.size;
  const grid = currentPuzzle.grid;
  const pins = [];

  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (board[r][c] === 2) pins.push([r, c]);
    }
  }

  const conflictSet = new Set();
  const reasons = new Set();

  for (let i = 0; i < pins.length; i++) {
    const [r1, c1] = pins[i];
    const reg1 = grid[r1][c1];
    for (let j = i + 1; j < pins.length; j++) {
      const [r2, c2] = pins[j];
      const reg2 = grid[r2][c2];
      let clash = false;
      if (r1 === r2) {
        clash = true;
        reasons.add('Zwei Check-ins in derselben Zeile');
      }
      if (c1 === c2) {
        clash = true;
        reasons.add('Zwei Check-ins in derselben Spalte');
      }
      if (reg1 === reg2) {
        clash = true;
        reasons.add('Zwei Check-ins im selben Viertel');
      }
      if (Math.abs(r1 - r2) <= 1 && Math.abs(c1 - c2) <= 1) {
        clash = true;
        reasons.add('Check-ins dürfen sich nicht berühren');
      }
      if (clash) {
        conflictSet.add(`${r1},${c1}`);
        conflictSet.add(`${r2},${c2}`);
      }
    }
  }

  // Compute auto-X cells (derived from placed pins when autoX is enabled)
  const autoXSet = new Set();
  if (saved.autoX) {
    for (const [pr, pc] of pins) {
      const preg = grid[pr][pc];
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          if (board[r][c] !== 0) continue;
          if (
            r === pr ||
            c === pc ||
            grid[r][c] === preg ||
            (Math.abs(r - pr) <= 1 && Math.abs(c - pc) <= 1)
          ) {
            autoXSet.add(`${r},${c}`);
          }
        }
      }
    }
  }

  return {
    pins,
    conflictSet,
    reasons: Array.from(reasons),
    autoXSet,
    won: pins.length === n && conflictSet.size === 0,
  };
}

const PIN_SVG = `
  <svg class="pin-icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 2.5C7.86 2.5 4.5 5.86 4.5 10c0 5.42 7.5 11.5 7.5 11.5s7.5-6.08 7.5-11.5c0-4.14-3.36-7.5-7.5-7.5z" fill="currentColor"/>
    <circle cx="12" cy="9.8" r="2.8" fill="var(--pin-dot)"/>
  </svg>
`;

const X_SVG = `
  <svg class="x-icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M7 7l10 10M17 7L7 17" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
  </svg>
`;

function renderBoard() {
  const n = currentPuzzle.size;
  const { pins, conflictSet, reasons, autoXSet, won } = analyzeBoard();

  const cells = boardEl.children;
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    const r = Number(cell.dataset.r);
    const c = Number(cell.dataset.c);
    const key = `${r},${c}`;
    const val = board[r][c];
    const isAutoX = val === 0 && autoXSet.has(key);
    const isConflict = conflictSet.has(key);
    const isHint = hintCell && hintCell.r === r && hintCell.c === c;

    cell.classList.toggle('has-pin', val === 2);
    cell.classList.toggle('has-x', val === 1);
    cell.classList.toggle('has-autox', isAutoX);
    cell.classList.toggle('is-conflict', isConflict);
    cell.classList.toggle('is-hint-good', Boolean(isHint && hintCell.type === 'good'));
    cell.classList.toggle('is-hint-warn', Boolean(isHint && hintCell.type === 'warn'));

    const desiredType = val === 2 ? 'pin' : val === 1 || isAutoX ? 'x' : 'empty';
    if (cell.dataset.rendered !== desiredType) {
      cell.dataset.rendered = desiredType;
      const slot = cell.querySelector('.mark-slot');
      if (slot) {
        if (desiredType === 'pin') {
          slot.innerHTML = PIN_SVG;
        } else if (desiredType === 'x') {
          slot.innerHTML = X_SVG;
        } else {
          slot.innerHTML = '';
        }
      }
    }
  }

  // Status pill
  statusPill.classList.remove('is-error', 'is-hint', 'is-win');
  if (won) {
    statusPill.textContent = 'Alle Check-ins perfekt platziert!';
    statusPill.classList.add('is-win');
  } else if (hintMessage) {
    statusPill.textContent = hintMessage;
    statusPill.classList.add('is-hint');
  } else if (reasons.length > 0) {
    statusPill.textContent = 'Hol dir zum Trost eine Umarmung 🤗';
    statusPill.classList.add('is-error');
  } else {
    const remaining = n - pins.length;
    statusPill.textContent =
      pins.length === 0
        ? `${n} Check-ins zu setzen`
        : remaining === 1
        ? `Noch 1 Check-in`
        : `${pins.length} / ${n} Check-ins gesetzt`;
  }

  btnUndo.disabled = history.length === 0;

  // Save in-progress board
  if (!currentPuzzle.isRandom) {
    const hasAny = board.some((row) => row.some((v) => v !== 0));
    if (hasAny && !won) {
      saved.inProgress[currentPuzzle.id] = cloneBoard(board);
    } else {
      delete saved.inProgress[currentPuzzle.id];
    }
    persist();
  }

  if (won && !isSolvedNow) {
    handleWin();
  }
}

function handleWin() {
  isSolvedNow = true;
  playTone('win');

  if (!currentPuzzle.isRandom) {
    saved.solved[currentPuzzle.id] = { solvedAt: new Date().toISOString() };
    delete saved.inProgress[currentPuzzle.id];
    persist();
  }

  winStampCode.textContent = currentPuzzle.code;
  winStampCity.textContent = currentPuzzle.name.toUpperCase();
  winCityTitle.textContent = `${currentPuzzle.emoji} ${currentPuzzle.name} besucht!`;
  winFact.textContent = currentPuzzle.fact;

  // Configure "Next City" button
  if (currentPuzzle.isRandom) {
    btnNextCity.textContent = `Nächstes ${currentPuzzle.size}×${currentPuzzle.size}-Rätsel →`;
    btnNextCity.classList.remove('hidden');
  } else if (currentPuzzle.isDaily) {
    const nextUnsolved = CITY_PUZZLES.find((c) => !saved.solved[c.id]);
    if (nextUnsolved) {
      btnNextCity.textContent = `Weiter nach ${nextUnsolved.name} →`;
      btnNextCity.classList.remove('hidden');
    } else {
      btnNextCity.classList.add('hidden');
    }
  } else {
    const idx = CITY_PUZZLES.findIndex((c) => c.id === currentPuzzle.id);
    const nextCity = CITY_PUZZLES[idx + 1];
    if (nextCity) {
      btnNextCity.textContent = `Weiter nach ${nextCity.name} →`;
      btnNextCity.classList.remove('hidden');
    } else {
      btnNextCity.classList.add('hidden');
    }
  }

  setTimeout(() => {
    if (isSolvedNow) {
      modalWin.classList.remove('hidden');
    }
  }, 420);
}

function pushUndo() {
  history.push(cloneBoard(board));
  if (history.length > 80) history.shift();
}

function clearHint() {
  hintCell = null;
  hintMessage = '';
}

function cycleCell(r, c) {
  if (isSolvedNow) return;
  clearHint();
  pushUndo();

  const { autoXSet } = analyzeBoard();
  const val = board[r][c];
  const isAutoX = val === 0 && autoXSet.has(`${r},${c}`);

  if (val === 0 && !isAutoX) {
    board[r][c] = 1; // empty -> X
    playTone('x');
  } else if (val === 1 || isAutoX) {
    board[r][c] = 2; // X -> Pin
    playTone('pin');
  } else {
    board[r][c] = 0; // Pin -> empty
    playTone('clear');
  }

  renderBoard();
}

function getCellFromPoint(clientX, clientY) {
  const el = document.elementFromPoint(clientX, clientY);
  if (!el) return null;
  const cell = el.closest('.cell');
  if (!cell || !boardEl.contains(cell)) return null;
  return { r: Number(cell.dataset.r), c: Number(cell.dataset.c) };
}

function applyDragToCell(r, c) {
  const key = `${r},${c}`;
  if (key === lastDraggedKey) return;
  lastDraggedKey = key;

  if (dragMode === 'paint-x' && board[r][c] === 0) {
    if (!dragSnapshotPushed) {
      pushUndo();
      dragSnapshotPushed = true;
    }
    board[r][c] = 1;
    playTone('x');
    renderBoard();
  } else if (dragMode === 'erase-x' && board[r][c] === 1) {
    if (!dragSnapshotPushed) {
      pushUndo();
      dragSnapshotPushed = true;
    }
    board[r][c] = 0;
    playTone('clear');
    renderBoard();
  }
}

// One-finger pointer handling on the board
boardEl.addEventListener('pointerdown', (e) => {
  if (isSolvedNow || e.button > 0) return;
  const cell = getCellFromPoint(e.clientX, e.clientY);
  if (!cell) return;

  e.preventDefault();
  boardEl.setPointerCapture(e.pointerId);
  pointerActive = true;
  pointerId = e.pointerId;
  startCell = cell;
  hasDragged = false;
  dragSnapshotPushed = false;
  lastDraggedKey = null;

  const val = board[cell.r][cell.c];
  dragMode = val === 0 ? 'paint-x' : val === 1 ? 'erase-x' : null;
});

boardEl.addEventListener('pointermove', (e) => {
  if (!pointerActive || e.pointerId !== pointerId || !dragMode) return;
  const cell = getCellFromPoint(e.clientX, e.clientY);
  if (!cell) return;

  if (!hasDragged && (cell.r !== startCell.r || cell.c !== startCell.c)) {
    hasDragged = true;
    clearHint();
    applyDragToCell(startCell.r, startCell.c);
  }
  if (hasDragged) {
    applyDragToCell(cell.r, cell.c);
  }
});

function finishPointer(e) {
  if (!pointerActive || e.pointerId !== pointerId) return;
  pointerActive = false;
  pointerId = null;

  if (!hasDragged && startCell) {
    cycleCell(startCell.r, startCell.c);
  }
  startCell = null;
  dragMode = null;
  hasDragged = false;
  lastDraggedKey = null;
}

boardEl.addEventListener('pointerup', finishPointer);
boardEl.addEventListener('pointercancel', finishPointer);

// Bottom thumb controls
btnUndo.addEventListener('click', () => {
  if (history.length === 0 || isSolvedNow) return;
  clearHint();
  board = history.pop();
  playTone('clear');
  renderBoard();
});

btnAutoX.addEventListener('click', () => {
  saved.autoX = !saved.autoX;
  persist();
  updateAutoXButton();
  renderBoard();
});

btnReset.addEventListener('click', () => {
  if (isSolvedNow) return;
  const hasAny = board.some((row) => row.some((v) => v !== 0));
  if (!hasAny) return;
  clearHint();
  pushUndo();
  board = createEmptyBoard(currentPuzzle.size);
  playTone('clear');
  renderBoard();
});

btnHint.addEventListener('click', () => {
  if (isSolvedNow) return;
  const n = currentPuzzle.size;
  const solSet = new Set(currentPuzzle.solution.map(([r, c]) => `${r},${c}`));

  // 1. Check if any placed pin is wrong
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (board[r][c] === 2 && !solSet.has(`${r},${c}`)) {
        hintCell = { r, c, type: 'warn' };
        hintMessage = 'Keine Werbung, yuhuuu! 🎉';
        renderBoard();
        return;
      }
    }
  }

  // 2. Otherwise reveal one missing true pin (preferring smallest region)
  const regionSizes = new Array(n).fill(0);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      regionSizes[currentPuzzle.grid[r][c]]++;
    }
  }

  const missing = currentPuzzle.solution
    .filter(([r, c]) => board[r][c] !== 2)
    .sort(([r1, c1], [r2, c2]) => {
      return regionSizes[currentPuzzle.grid[r1][c1]] - regionSizes[currentPuzzle.grid[r2][c2]];
    });

  if (missing.length > 0) {
    const [r, c] = missing[0];
    pushUndo();
    board[r][c] = 2;
    hintCell = { r, c, type: 'good' };
    hintMessage = 'Keine Werbung, yuhuuu! 🎉';
    playTone('pin');
    renderBoard();
  }
});

// Navigation & Modals
btnBack.addEventListener('click', showPassport);

dailyCardBtn.addEventListener('click', () => openPuzzle(getDaily()));

document.querySelectorAll('[data-random-size]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const size = Number(btn.dataset.randomSize);
    startRandomPuzzle(size);
  });
});

function startRandomPuzzle(size) {
  const generated = generatePuzzle(size, Date.now() ^ Math.floor(Math.random() * 1e9));
  if (!generated) return;
  const diffMap = { 5: 'Leicht', 6: 'Entspannt', 7: 'Knifflig', 8: 'Meister' };
  openPuzzle({
    id: `random-${size}-${Date.now()}`,
    isRandom: true,
    name: 'Freie Reise',
    country: 'Zufalls-Karte',
    code: 'EUR',
    emoji: '✈️',
    difficulty: diffMap[size] || 'Entspannt',
    size,
    fact: 'Ein frisches, eindeutig lösbares Rätsel nur für dich – jederzeit für eine neue Runde bereit.',
    grid: generated.grid,
    solution: generated.solution,
  });
}

btnNextCity.addEventListener('click', () => {
  modalWin.classList.add('hidden');
  if (currentPuzzle.isRandom) {
    startRandomPuzzle(currentPuzzle.size);
  } else if (currentPuzzle.isDaily) {
    const nextUnsolved = CITY_PUZZLES.find((c) => !saved.solved[c.id]);
    if (nextUnsolved) openPuzzle(nextUnsolved);
    else showPassport();
  } else {
    const idx = CITY_PUZZLES.findIndex((c) => c.id === currentPuzzle.id);
    const nextCity = CITY_PUZZLES[idx + 1];
    if (nextCity) openPuzzle(nextCity);
    else showPassport();
  }
});

btnWinPassport.addEventListener('click', showPassport);

function openRulesModal() {
  modalRules.classList.remove('hidden');
}

function closeRulesModal() {
  modalRules.classList.add('hidden');
}

btnRulesHome.addEventListener('click', openRulesModal);
btnRulesGame.addEventListener('click', openRulesModal);
btnCloseRules.addEventListener('click', closeRulesModal);
modalRules.addEventListener('click', (e) => {
  if (e.target === modalRules) closeRulesModal();
});

btnThemeHome.addEventListener('click', () => {
  saved.darkMode = !saved.darkMode;
  persist();
  applyTheme();
});

btnSoundGame.addEventListener('click', () => {
  saved.sound = !saved.sound;
  persist();
  updateSoundButton();
  if (saved.sound) playTone('pin');
});

// Init
applyTheme();
renderPassport();
