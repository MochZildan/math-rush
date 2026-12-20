/* ==========================================================================
   MATH RUSH
   A dependency-free mental math game.

   Structure:
   1. Constants & utilities
   2. Local storage
   3. Audio, theme, toast
   4. Modal & screen routing
   5. Setup screen
   6. Question generator
   7. Game engine (timer, scoring, input)
   8. Results
   9. History & stats
   10. Initialisation
   ========================================================================== */
(function () {
  'use strict';

  /* ------------------------------------------------------------------ *
   * 1. Constants & utilities
   * ------------------------------------------------------------------ */
  const STORAGE_KEY = 'mathrush.v1';
  const HISTORY_LIMIT = 50;
  const RECENT_LIMIT = 50;
  const MISSED_LIMIT = 10;

  const LEVELS = {
    1: {
      level: 1,
      name: 'Units',
      rangeLabel: 'Numbers 1–9',
      min: 1,
      max: 9,
      duration: 2,
      inputOnly: true
    },
    '1.1': {
      level: 1.1,
      name: 'Two-step',
      rangeLabel: 'Two operations · 1–9',
      min: 1,
      max: 9,
      duration: 5,
      inputOnly: true,
      multi: true
    },
    2: {
      level: 2,
      name: 'Tens',
      rangeLabel: 'Numbers 10–99',
      min: 10,
      max: 99,
      duration: 10,
      inputOnly: true
    },
    3: {
      level: 3,
      name: 'Hundreds',
      rangeLabel: 'Numbers 100–999',
      min: 100,
      max: 999,
      duration: 10
    }
  };

  const LEVEL_IDS = [1, 1.1, 2, 3];

  const MODES = {
    mc: { id: 'mc', name: 'Multiple choice', short: 'Multiple choice' },
    input: { id: 'input', name: 'Short answer', short: 'Short answer' }
  };

  const OPS = {
    add: { id: 'add', symbol: '+', label: 'Addition', spoken: 'plus' },
    sub: { id: 'sub', symbol: '−', label: 'Subtraction', spoken: 'minus' },
    mul: { id: 'mul', symbol: '×', label: 'Multiplication', spoken: 'times' },
    div: { id: 'div', symbol: '÷', label: 'Division', spoken: 'divided by' }
  };

  const OP_IDS = Object.keys(OPS);
  const SCORE_BASE = 10;
  const STREAK_STEP = 3;
  const STREAK_BONUS = 5;
  const STREAK_BONUS_CAP = 15;

  const DEFAULT_STORE = {
    version: 1,
    settings: { theme: 'system', sound: true },
    bests: {},
    history: [],
    stats: { games: 0, totalAnswered: 0, totalCorrect: 0, bestStreak: 0 }
  };

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  const cryptoObj = typeof window !== 'undefined' ? window.crypto : null;

  /** Unbiased random integer in an inclusive range, with Math.random fallback. */
  function randomInt(min, max) {
    min = Math.ceil(min);
    max = Math.floor(max);
    if (max < min) {
      const swap = min;
      min = max;
      max = swap;
    }
    const range = max - min + 1;
    if (range <= 0) return min;

    if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
      const maxUint = 4294967296;
      const limit = Math.floor(maxUint / range) * range;
      const buffer = new Uint32Array(1);
      let value;
      do {
        cryptoObj.getRandomValues(buffer);
        value = buffer[0];
      } while (value >= limit);
      return min + (value % range);
    }

    return min + Math.floor(Math.random() * range);
  }

  /** Fisher–Yates shuffle. */
  function shuffle(items) {
    const copy = items.slice();
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = randomInt(0, i);
      const temp = copy[i];
      copy[i] = copy[j];
      copy[j] = temp;
    }
    return copy;
  }

  function formatNumber(value) {
    return Math.round(Number(value) || 0).toLocaleString('en-US');
  }

  function formatSeconds(value) {
    return `${(Number(value) || 0).toFixed(1)}s`;
  }

  function formatPercent(value) {
    return `${(Number(value) || 0).toFixed(1)}%`;
  }

  function formatDate(isoDate) {
    const date = new Date(isoDate);
    if (Number.isNaN(date.getTime())) return 'Unknown date';
    try {
      return new Intl.DateTimeFormat('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric'
      }).format(date);
    } catch (error) {
      return date.toLocaleDateString();
    }
  }

  function makeId() {
    return `${Date.now().toString(36)}-${randomInt(0, 1679615).toString(36)}`;
  }

  function bestKey(level, mode) {
    return `L${level}|${mode}`;
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function prefersReducedMotion() {
    return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  /* ------------------------------------------------------------------ *
   * 2. Local storage
   * ------------------------------------------------------------------ */
  let storageAvailable = true;
  let store = loadStore();

  function loadStore() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return clone(DEFAULT_STORE);
      return normalizeStore(JSON.parse(raw));
    } catch (error) {
      console.warn('MATH RUSH: could not read local data.', error);
      storageAvailable = false;
      return clone(DEFAULT_STORE);
    }
  }

  function normalizeStore(input) {
    const output = clone(DEFAULT_STORE);
    if (!input || typeof input !== 'object') return output;

    if (input.settings && typeof input.settings === 'object') {
      output.settings.theme = ['system', 'light', 'dark'].includes(input.settings.theme)
        ? input.settings.theme
        : 'system';
      output.settings.sound = typeof input.settings.sound === 'boolean' ? input.settings.sound : true;
    }

    if (input.bests && typeof input.bests === 'object' && !Array.isArray(input.bests)) {
      Object.entries(input.bests).forEach(([key, value]) => {
        const match = key.match(/^L(1\.1|[123])\|(mc|input)$/);
        if (!match || !value || typeof value !== 'object') return;
        const keyLevel = Number(match[1]);
        const keyMode = match[2];
        // Input-only levels no longer have multiple-choice records.
        if (LEVELS[keyLevel].inputOnly && keyMode === 'mc') return;
        output.bests[key] = {
          score: Number.isFinite(Number(value.score)) ? Math.max(0, Math.round(Number(value.score))) : 0,
          accuracy: Number.isFinite(Number(value.accuracy)) ? clamp(Number(value.accuracy), 0, 100) : 0,
          avgTime: Number.isFinite(Number(value.avgTime)) ? Math.max(0, Number(value.avgTime)) : 0,
          date: typeof value.date === 'string' ? value.date : new Date().toISOString()
        };
      });
    }

    if (Array.isArray(input.history)) {
      output.history = input.history
        .filter((entry) => entry && typeof entry === 'object')
        .filter((entry) => LEVEL_IDS.includes(Number(entry.level)) && ['mc', 'input'].includes(entry.mode))
        .slice(0, HISTORY_LIMIT)
        .map(sanitizeHistoryEntry);
    }

    if (input.stats && typeof input.stats === 'object') {
      output.stats.games = Math.max(0, Math.floor(Number(input.stats.games) || 0));
      output.stats.totalAnswered = Math.max(0, Math.floor(Number(input.stats.totalAnswered) || 0));
      output.stats.totalCorrect = Math.max(0, Math.floor(Number(input.stats.totalCorrect) || 0));
      output.stats.bestStreak = Math.max(0, Math.floor(Number(input.stats.bestStreak) || 0));
    }

    return output;
  }

  function sanitizeHistoryEntry(entry) {
    const level = LEVEL_IDS.includes(Number(entry.level)) ? Number(entry.level) : 1;
    let mode = ['mc', 'input'].includes(entry.mode) ? entry.mode : 'input';
    if (LEVELS[level].inputOnly) mode = 'input';
    return {
      id: typeof entry.id === 'string' ? entry.id : makeId(),
      date: typeof entry.date === 'string' ? entry.date : new Date().toISOString(),
      level,
      mode,
      operations: Array.isArray(entry.operations)
        ? entry.operations.filter((op) => OP_IDS.includes(op))
        : OP_IDS.slice(),
      duration: Number.isFinite(Number(entry.duration)) ? Number(entry.duration) : LEVELS[level].duration,
      score: Math.max(0, Math.round(Number(entry.score) || 0)),
      correct: Math.max(0, Math.floor(Number(entry.correct) || 0)),
      wrong: Math.max(0, Math.floor(Number(entry.wrong) || 0)),
      answered: Math.max(0, Math.floor(Number(entry.answered) || 0)),
      unanswered: Math.max(0, Math.floor(Number(entry.unanswered) || 0)),
      accuracy: clamp(Number(entry.accuracy) || 0, 0, 100),
      avgTime: Math.max(0, Number(entry.avgTime) || 0),
      bestStreak: Math.max(0, Math.floor(Number(entry.bestStreak) || 0)),
      completed: entry.completed !== false
    };
  }

  function saveStore() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
      storageAvailable = true;
    } catch (error) {
      if (storageAvailable) {
        storageAvailable = false;
        console.warn('MATH RUSH: local storage is unavailable.', error);
        toast('Local storage is unavailable. Progress will not persist.', 'warning');
      }
    }
  }

  /* ------------------------------------------------------------------ *
   * 3. Audio, theme, toast
   * ------------------------------------------------------------------ */
  let audioCtx = null;

  function getAudioContext() {
    if (!store.settings.sound) return null;
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return null;
      if (!audioCtx) audioCtx = new AudioContextClass();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      return audioCtx;
    } catch (error) {
      return null;
    }
  }

  /** Short synthesised tone. No audio files are required. */
  function beep(frequency, duration = 0.1, type = 'sine', volume = 0.06, delay = 0) {
    const context = getAudioContext();
    if (!context) return;
    try {
      const start = context.currentTime + delay;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = type;
      oscillator.frequency.setValueAtTime(frequency, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(volume, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(start);
      oscillator.stop(start + duration + 0.03);
    } catch (error) {
      // Audio is optional; never let it break gameplay.
    }
  }

  function playCorrect() {
    beep(660, 0.09, 'sine', 0.06);
    beep(990, 0.13, 'sine', 0.05, 0.075);
  }

  function playWrong() {
    beep(180, 0.16, 'square', 0.045);
    beep(140, 0.18, 'square', 0.035, 0.12);
  }

  function playTick() {
    beep(880, 0.045, 'sine', 0.035);
  }

  function playGo() {
    beep(1046, 0.18, 'sine', 0.065);
  }

  function playGameOver() {
    beep(440, 0.14, 'sine', 0.05);
    beep(330, 0.16, 'sine', 0.05, 0.12);
    beep(220, 0.24, 'sine', 0.045, 0.24);
  }

  const themeQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function resolveTheme(theme) {
    if (theme === 'system') return themeQuery && themeQuery.matches ? 'dark' : 'light';
    return theme === 'dark' ? 'dark' : 'light';
  }

  function applyTheme(theme, persist = true) {
    const resolved = resolveTheme(theme);
    document.documentElement.dataset.theme = resolved;
    if (persist) {
      store.settings.theme = theme;
      saveStore();
    }

    const moon = $('#themeIconMoon');
    const sun = $('#themeIconSun');
    const toggle = $('#themeToggle');
    if (moon) moon.hidden = resolved === 'dark';
    if (sun) sun.hidden = resolved !== 'dark';
    if (toggle) {
      toggle.setAttribute('aria-label', resolved === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
      toggle.setAttribute('aria-pressed', String(resolved === 'dark'));
    }

    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', resolved === 'dark' ? '#070e1a' : '#f4f7fc');
  }

  function updateSoundButtons() {
    $$('.js-sound-toggle').forEach((button) => {
      button.setAttribute('aria-pressed', String(store.settings.sound));
      button.setAttribute('aria-label', store.settings.sound ? 'Mute sound effects' : 'Enable sound effects');
      const onIcon = $('.sound-on', button);
      const offIcon = $('.sound-off', button);
      if (onIcon) onIcon.hidden = !store.settings.sound;
      if (offIcon) offIcon.hidden = store.settings.sound;
    });
  }

  function toast(message, type = 'info') {
    const region = $('#toastRegion');
    if (!region) return;
    const item = document.createElement('div');
    item.className = `toast toast-${type}`;
    item.textContent = message;
    region.append(item);
    window.setTimeout(() => {
      item.classList.add('is-out');
      window.setTimeout(() => item.remove(), 320);
    }, 3200);
  }

  /* ------------------------------------------------------------------ *
   * 4. Modal & screen routing
   * ------------------------------------------------------------------ */
  let modalOpen = false;
  let modalClosable = true;
  let modalReturnFocus = null;

  function openModal(options) {
    const backdrop = $('#modalBackdrop');
    const title = $('#modalTitle');
    const body = $('#modalBody');
    const actions = $('#modalActions');
    if (!backdrop || !title || !body || !actions) return;

    title.textContent = options.title || '';
    body.innerHTML = options.body || '';
    actions.innerHTML = '';
    modalClosable = options.closable !== false;
    modalReturnFocus = document.activeElement;

    (options.actions || []).forEach((action) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `btn ${
        action.variant === 'danger' ? 'btn-danger' : action.variant === 'ghost' ? 'btn-ghost' : 'btn-primary'
      }`;
      button.textContent = action.label;
      button.addEventListener('click', () => {
        if (typeof action.onClick === 'function') action.onClick();
      });
      actions.append(button);
    });

    const closeButton = $('#modalClose');
    if (closeButton) closeButton.hidden = !modalClosable;

    backdrop.hidden = false;
    modalOpen = true;
    document.body.classList.add('modal-open');

    const focusTarget = actions.querySelector('button') || closeButton || $('.modal');
    if (focusTarget) window.setTimeout(() => focusTarget.focus({ preventScroll: true }), 20);
  }

  function closeModal() {
    if (!modalOpen) return;
    const backdrop = $('#modalBackdrop');
    if (backdrop) backdrop.hidden = true;
    modalOpen = false;
    document.body.classList.remove('modal-open');
    if (modalReturnFocus && typeof modalReturnFocus.focus === 'function') {
      modalReturnFocus.focus({ preventScroll: true });
    }
    modalReturnFocus = null;
  }

  function openHowTo() {
    openModal({
      title: 'How to play',
      body: `
        <p>Pick a level, then answer before each question's clock runs out.</p>
        <ul>
          <li><strong>+10 points</strong> for every correct answer.</li>
          <li><strong>Streak bonus:</strong> +5 at 3 in a row, +10 at 6, and +15 at 9 or more.</li>
          <li><strong>Wrong answer:</strong> scores 0 and resets the streak. The run continues.</li>
          <li><strong>Multiple choice:</strong> click an option, or press 1–4 / A–D. Available in level 3.</li>
          <li><strong>Short answer:</strong> type the number and press Enter.</li>
          <li><strong>Per-question timer:</strong> Units 5s, Two-step 15s, Tens 20s, Hundreds 20s. A timeout ends the run.</li>
        </ul>
        <p>Your best scores and run history stay in this browser.</p>
      `,
      actions: [{ label: 'Close', variant: 'primary', onClick: closeModal }]
    });
  }

  const SCREEN_IDS = ['home', 'setup', 'game', 'results', 'history'];
  let currentScreen = 'home';

  function showScreen(name, focus = true) {
    if (!SCREEN_IDS.includes(name)) name = 'home';
    SCREEN_IDS.forEach((screenName) => {
      const screen = document.getElementById(`screen-${screenName}`);
      if (!screen) return;
      const active = screenName === name;
      screen.hidden = !active;
      screen.classList.toggle('is-active', active);
    });

    currentScreen = name;
    document.body.classList.toggle('game-active', name === 'game');
    updateNav(name);
    closeModal();
    window.scrollTo({ top: 0, behavior: 'auto' });

    if (!focus) return;
    const screen = document.getElementById(`screen-${name}`);
    if (!screen) return;
    const target = screen.querySelector('[data-screen-focus]') || screen.querySelector('h1, h2');
    if (target) {
      target.setAttribute('tabindex', '-1');
      window.setTimeout(() => target.focus({ preventScroll: true }), 30);
    }
  }

  function updateNav(name) {
    const activeMap = { home: 'home', setup: 'setup', game: 'setup', results: 'setup', history: 'history' };
    const active = activeMap[name];
    $$('[data-nav]').forEach((button) => {
      const isActive = button.dataset.nav === active;
      button.classList.toggle('is-active', isActive);
      if (button.classList.contains('nav-link')) {
        if (isActive) button.setAttribute('aria-current', 'page');
        else button.removeAttribute('aria-current');
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * 5. Setup screen
   * ------------------------------------------------------------------ */
  const setup = {
    level: 1,
    mode: 'input',
    operations: new Set(OP_IDS)
  };

  /**
   * Levels 1, 1.1, and 2 are short-answer only. Keep the mode control in sync
   * with the selected level and lock the multiple-choice card when needed.
   */
  function syncModeAvailability() {
    const level = LEVELS[setup.level];
    const inputOnly = Boolean(level && level.inputOnly);
    if (inputOnly) setup.mode = 'input';

    const mcInput = $('input[name="mode"][value="mc"]');
    const mcCard = mcInput ? mcInput.closest('.choice-card') : null;
    if (mcInput) mcInput.disabled = inputOnly;
    if (mcCard) {
      mcCard.classList.toggle('is-locked', inputOnly);
      mcCard.setAttribute('aria-disabled', String(inputOnly));
      if (inputOnly) mcCard.title = 'Levels 1, 1.1, and 2 use short answer only.';
      else mcCard.removeAttribute('title');
    }

    const note = $('#modeLockNote');
    if (note) note.hidden = !inputOnly;

    $$('input[name="mode"]').forEach((input) => {
      input.checked = input.value === setup.mode;
    });
  }

  function syncSetupInputs() {
    $$('input[name="level"]').forEach((input) => {
      input.checked = Number(input.value) === setup.level;
    });
    $$('input[name="mode"]').forEach((input) => {
      input.checked = input.value === setup.mode;
    });
    $$('input[name="op"]').forEach((input) => {
      input.checked = setup.operations.has(input.value);
    });
    const selectAll = $('#selectAllOps');
    if (selectAll) {
      selectAll.textContent = setup.operations.size === OP_IDS.length ? 'Clear all' : 'Select all';
    }
  }

  function renderSetupSummary() {
    syncModeAvailability();
    const level = LEVELS[setup.level];
    const mode = MODES[setup.mode];
    if (!level || !mode) return;

    const summaryLevel = $('#summaryLevel');
    const summaryTime = $('#summaryTime');
    const summaryMode = $('#summaryMode');
    const summaryOps = $('#summaryOps');
    if (summaryLevel) summaryLevel.textContent = `${level.level} · ${level.name}`;
    if (summaryTime) summaryTime.textContent = `${level.duration} seconds per question`;
    if (summaryMode) summaryMode.textContent = mode.name;
    if (summaryOps) {
      summaryOps.textContent = setup.operations.size
        ? OP_IDS.filter((op) => setup.operations.has(op))
            .map((op) => OPS[op].symbol)
            .join(' ')
        : 'None selected';
    }

    const best = store.bests[bestKey(setup.level, setup.mode)];
    const summaryBest = $('#summaryBest');
    const summaryBestMeta = $('#summaryBestMeta');
    if (summaryBest) summaryBest.textContent = best ? formatNumber(best.score) : '—';
    if (summaryBestMeta) {
      summaryBestMeta.textContent = best
        ? `${formatPercent(best.accuracy)} accuracy · ${formatSeconds(best.avgTime)} avg`
        : 'No record for this setup yet';
    }

    const hasOps = setup.operations.size > 0;
    const startButton = $('#startGameBtn');
    if (startButton) startButton.disabled = !hasOps;
    const error = $('#opsError');
    if (error) error.hidden = hasOps;

    const selectAll = $('#selectAllOps');
    if (selectAll) {
      selectAll.textContent = setup.operations.size === OP_IDS.length ? 'Clear all' : 'Select all';
    }
  }

  function applyConfigToSetup(config) {
    setup.level = LEVELS[config.level] ? Number(config.level) : 1;
    setup.mode = MODES[config.mode] ? config.mode : 'input';
    if (LEVELS[setup.level].inputOnly) setup.mode = 'input';
    const operations = Array.isArray(config.operations) ? config.operations.filter((op) => OP_IDS.includes(op)) : [];
    setup.operations = new Set(operations.length ? operations : OP_IDS);
    syncSetupInputs();
    renderSetupSummary();
  }

  function bindSetupEvents() {
    $$('input[name="level"]').forEach((input) => {
      input.addEventListener('change', () => {
        if (!input.checked) return;
        setup.level = Number(input.value);
        renderSetupSummary();
      });
    });

    $$('input[name="mode"]').forEach((input) => {
      input.addEventListener('change', () => {
        if (!input.checked) return;
        if (LEVELS[setup.level].inputOnly) {
          setup.mode = 'input';
          renderSetupSummary();
          return;
        }
        setup.mode = input.value;
        renderSetupSummary();
      });
    });

    $$('input[name="op"]').forEach((input) => {
      input.addEventListener('change', () => {
        if (input.checked) setup.operations.add(input.value);
        else setup.operations.delete(input.value);
        renderSetupSummary();
      });
    });

    const selectAll = $('#selectAllOps');
    if (selectAll) {
      selectAll.addEventListener('click', () => {
        if (setup.operations.size === OP_IDS.length) setup.operations = new Set();
        else setup.operations = new Set(OP_IDS);
        syncSetupInputs();
        renderSetupSummary();
      });
    }

    const startButton = $('#startGameBtn');
    if (startButton) {
      startButton.addEventListener('click', () => {
        if (setup.operations.size === 0) {
          const error = $('#opsError');
          if (error) error.hidden = false;
          return;
        }
        startGame({
          level: setup.level,
          mode: setup.mode,
          operations: OP_IDS.filter((op) => setup.operations.has(op)),
          duration: LEVELS[setup.level].duration
        });
      });
    }
  }

  function renderHomeStats() {
    const scores = Object.values(store.bests)
      .map((best) => Number(best.score))
      .filter((score) => Number.isFinite(score));
    const bestScore = scores.length ? Math.max(...scores) : null;
    const previewBest = $('#previewBest');
    if (previewBest) previewBest.textContent = bestScore === null ? '—' : formatNumber(bestScore);

    const note = $('#homeRunsNote');
    if (note) {
      if (store.stats.games === 0) {
        note.textContent = 'No runs yet.';
      } else {
        note.textContent = `${formatNumber(store.stats.games)} run${
          store.stats.games === 1 ? '' : 's'
        } completed · ${formatPercent(
          store.stats.totalAnswered ? (store.stats.totalCorrect / store.stats.totalAnswered) * 100 : 0
        )} overall accuracy`;
      }
    }
  }

  function bindGlobalNavigation() {
    document.addEventListener('click', (event) => {
      const navButton = event.target.closest('[data-nav]');
      if (navButton) {
        const target = navButton.dataset.nav;
        if (target === 'home') {
          showScreen('home');
        } else if (target === 'setup') {
          renderSetupSummary();
          showScreen('setup');
        } else if (target === 'history') {
          renderHistory();
          showScreen('history');
        }
        return;
      }

      const levelButton = event.target.closest('[data-level]');
      if (levelButton) {
        const level = Number(levelButton.dataset.level);
        if (LEVELS[level]) {
          setup.level = level;
          if (LEVELS[level].inputOnly) setup.mode = 'input';
          syncSetupInputs();
          renderSetupSummary();
          showScreen('setup');
        }
        return;
      }

      const actionButton = event.target.closest('[data-action]');
      if (actionButton) {
        if (actionButton.dataset.action === 'play') {
          renderSetupSummary();
          showScreen('setup');
        } else if (actionButton.dataset.action === 'how-to') {
          openHowTo();
        }
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * 6. Question generator
   * ------------------------------------------------------------------ */
  function buildQuestion(op, level) {
    const range = LEVELS[level];
    let a;
    let b;
    let answer;

    switch (op) {
      case 'add':
        a = randomInt(range.min, range.max);
        b = randomInt(range.min, range.max);
        answer = a + b;
        break;
      case 'sub':
        a = randomInt(range.min, range.max);
        b = randomInt(range.min, range.max);
        if (b > a) {
          const swap = a;
          a = b;
          b = swap;
        }
        answer = a - b;
        break;
      case 'mul':
        a = randomInt(level === 1 ? Math.max(2, range.min) : range.min, range.max);
        b = randomInt(2, 9);
        answer = a * b;
        break;
      case 'div':
        b = randomInt(2, 9);
        answer = randomInt(range.min, range.max);
        a = b * answer;
        break;
      default:
        throw new Error(`Unknown operation: ${op}`);
    }

    return { a, b, op, answer, key: `${op}:${a}:${b}` };
  }

  /** Build four unique, plausible options including the correct answer. */
  function buildOptions(question) {
    const { answer, a, b, op } = question;
    const values = new Set([answer]);
    const candidates = [];
    const deltas = [1, -1, 2, -2, 3, -3, 9, -9, 10, -10, 11, -11, 20, -20, 100, -100];

    deltas.forEach((delta) => candidates.push(answer + delta));
    if (op === 'mul') {
      candidates.push(answer + a, answer - a, answer + b, answer - b);
    }
    if (op === 'div') {
      candidates.push(answer + 1, answer - 1, answer + 2, answer - 2);
    }
    if (op === 'add' || op === 'sub') {
      candidates.push(a + b + 1, a + b - 1);
    }

    shuffle(candidates).forEach((value) => {
      if (values.size >= 4) return;
      if (!Number.isInteger(value)) return;
      if (value < 0) return;
      if (value === 0 && answer !== 0 && op !== 'sub') return;
      if (values.has(value)) return;
      values.add(value);
    });

    let step = 1;
    while (values.size < 4) {
      const value = answer + step;
      if (!values.has(value)) values.add(value);
      step += 1;
    }

    return shuffle(Array.from(values));
  }

  /** Build the first step of a two-operation expression. */
  function buildFirstStep(op, range) {
    switch (op) {
      case 'add': {
        const a = randomInt(range.min, range.max);
        const b = randomInt(range.min, range.max);
        return { a, b, value: a + b };
      }
      case 'sub': {
        let a = randomInt(range.min, range.max);
        let b = randomInt(range.min, range.max);
        if (b > a) {
          const swap = a;
          a = b;
          b = swap;
        }
        return { a, b, value: a - b };
      }
      case 'mul': {
        const a = randomInt(2, range.max);
        const b = randomInt(2, range.max);
        return { a, b, value: a * b };
      }
      case 'div': {
        const b = randomInt(2, range.max);
        const quotient = randomInt(range.min, range.max);
        return { a: b * quotient, b, value: quotient };
      }
      default:
        return null;
    }
  }

  /** Build the second step, keeping subtraction and division valid. */
  function buildSecondStep(op, value, range) {
    switch (op) {
      case 'add': {
        const c = randomInt(range.min, range.max);
        return { c, value: value + c };
      }
      case 'sub': {
        if (value < range.min) return null;
        const c = randomInt(range.min, Math.min(range.max, value));
        return { c, value: value - c };
      }
      case 'mul': {
        const c = randomInt(2, range.max);
        return { c, value: value * c };
      }
      case 'div': {
        const divisors = [];
        for (let divisor = 2; divisor <= range.max; divisor += 1) {
          if (value % divisor === 0) divisors.push(divisor);
        }
        if (divisors.length === 0) return null;
        const c = divisors[randomInt(0, divisors.length - 1)];
        return { c, value: value / c };
      }
      default:
        return null;
    }
  }

  function finalizeMultiQuestion(parts, recentKeys) {
    const { first, second, op1, op2, key } = parts;
    const question = {
      kind: 'multi',
      a: first.a,
      b: first.b,
      c: second.c,
      op1,
      op2,
      answer: second.value,
      key,
      label: `${OPS[op1].label} → ${OPS[op2].label}`,
      ariaLabel: `What is open parenthesis ${first.a} ${OPS[op1].spoken} ${first.b} close parenthesis ${OPS[op2].spoken} ${second.c}?`,
      tokens: [
        { text: '(', cls: 'paren' },
        { text: String(first.a) },
        { text: OPS[op1].symbol, cls: 'op' },
        { text: String(first.b) },
        { text: ')', cls: 'paren' },
        { text: OPS[op2].symbol, cls: 'op' },
        { text: String(second.c) },
        { text: '=', cls: 'eq' },
        { text: '?', cls: 'qmark' }
      ]
    };

    recentKeys.push(question.key);
    if (recentKeys.length > RECENT_LIMIT) {
      recentKeys.splice(0, recentKeys.length - RECENT_LIMIT);
    }
    return question;
  }

  /** Generate a two-operation question such as (4 + 5) × 3. */
  function buildMultiQuestion(config, recentKeys) {
    const range = LEVELS[config.level];
    const operations = config.operations.length ? config.operations : OP_IDS;
    const lastKey = recentKeys.length ? recentKeys[recentKeys.length - 1] : null;

    for (let pass = 0; pass < 2; pass += 1) {
      if (pass === 1) recentKeys.length = 0;
      for (let attempt = 0; attempt < 240; attempt += 1) {
        const op1 = operations[randomInt(0, operations.length - 1)];
        const op2 = operations[randomInt(0, operations.length - 1)];
        const first = buildFirstStep(op1, range);
        if (!first) continue;
        const second = buildSecondStep(op2, first.value, range);
        if (!second) continue;

        const key = `multi:${op1}:${first.a}:${first.b}:${op2}:${second.c}`;
        if (key === lastKey || recentKeys.includes(key)) continue;

        return finalizeMultiQuestion({ first, second, op1, op2, key }, recentKeys);
      }
    }

    // Guaranteed fallback so a run can never stall.
    return finalizeMultiQuestion(
      {
        first: { a: 2, b: 3, value: 5 },
        second: { c: 4, value: 9 },
        op1: 'add',
        op2: 'add',
        key: 'multi:add:2:3:add:4'
      },
      recentKeys
    );
  }

  /** Generate a question, avoiding recent combinations and balancing operations. */
  function generateQuestion(config, recentKeys, opBag) {
    const level = LEVELS[config.level];
    let question = null;

    if (level.multi) {
      question = buildMultiQuestion(config, recentKeys);
    } else {
      for (let attempt = 0; attempt < 120; attempt += 1) {
        if (opBag.length === 0) {
          opBag.push(...shuffle(config.operations));
        }
        const op = opBag.pop();
        const candidate = buildQuestion(op, config.level);
        if (!recentKeys.includes(candidate.key)) {
          question = candidate;
          break;
        }
      }

      if (!question) {
        // The recent buffer can exhaust very small question spaces (for example
        // Level 1 subtraction). Reset it, but still avoid repeating the last key.
        const lastKey = recentKeys.length ? recentKeys[recentKeys.length - 1] : null;
        recentKeys.length = 0;
        for (let attempt = 0; attempt < 60; attempt += 1) {
          const op = config.operations[randomInt(0, config.operations.length - 1)];
          const candidate = buildQuestion(op, config.level);
          if (candidate.key !== lastKey) {
            question = candidate;
            break;
          }
        }
        if (!question) {
          const op = config.operations[randomInt(0, config.operations.length - 1)];
          question = buildQuestion(op, config.level);
        }
      }

      recentKeys.push(question.key);
      if (recentKeys.length > RECENT_LIMIT) {
        recentKeys.splice(0, recentKeys.length - RECENT_LIMIT);
      }
    }

    if (config.mode === 'mc' && !level.inputOnly) {
      question.options = buildOptions(question);
    }

    return question;
  }

  /* ------------------------------------------------------------------ *
   * 7. Game engine
   * ------------------------------------------------------------------ */
  let game = null;
  let lastConfig = null;
  let lastResult = null;
  let countTimer = 0;

  function startGame(config) {
    const token = (game ? game.token : 0) + 1;
    clearGameTimers();
    closeModal();

    // The level definition is the source of truth for time and mode.
    const levelConfig = LEVELS[config.level];
    if (levelConfig) {
      if (levelConfig.inputOnly) config.mode = 'input';
      config.duration = levelConfig.duration;
    }

    lastConfig = {
      level: config.level,
      mode: config.mode,
      operations: config.operations.slice(),
      duration: config.duration
    };

    game = {
      token,
      active: true,
      phase: 'countdown',
      config: lastConfig,
      durationMs: config.duration * 1000,
      deadline: 0,
      tickId: 0,
      endTimer: 0,
      feedbackTimer: 0,
      countdownTimers: [],
      score: 0,
      streak: 0,
      bestStreak: 0,
      answered: 0,
      correct: 0,
      wrong: 0,
      missed: [],
      totalAnswerTime: 0,
      presented: 0,
      locked: true,
      current: null,
      recentKeys: [],
      opBag: [],
      answerStart: 0,
      lastAnnounced: null
    };

    // Reset the gameplay UI before the countdown.
    $('#timerText').textContent = String(config.duration);
    $('#scoreText').textContent = '0';
    $('#questionNumber').textContent = '1';
    $('#streakText').textContent = '0';
    $('#timerCard').classList.remove('is-warning', 'is-critical');
    $('#streakCard').classList.remove('is-hot');
    $('#streakMeter').classList.remove('is-hot');
    $('#timeTrack').classList.remove('is-warning', 'is-critical');
    $('#timeTrack').setAttribute('aria-valuenow', '100');
    $('#timeFill').style.transform = 'scaleX(1)';
    $('#feedback').textContent = '';
    $('#feedback').className = 'feedback';
    $('#optionsGrid').innerHTML = '';
    $('#optionsGrid').hidden = false;
    $('#answerForm').hidden = true;
    $('#answerInput').value = '';
    $('#answerInput').disabled = false;
    $('#answerInput').classList.remove('is-wrong');
    $('#submitAnswerBtn').disabled = false;
    $('#questionCard').classList.remove('is-shaking', 'is-entering');
    $('#gameLevelChip').textContent = `Level ${config.level} · ${LEVELS[config.level].name}`;
    $('#gameModeChip').textContent = MODES[config.mode].name;
    $('#questionMeta').textContent = `Level ${config.level} · ${LEVELS[config.level].name}`;
    $('#equation').textContent = '';
    updateStreakDots(0);
    updateHud();

    showScreen('game', false);
    runCountdown(token);
  }

  function runCountdown(token) {
    const overlay = $('#countdownOverlay');
    const numberElement = $('#countdownNumber');
    const labelElement = $('#countdownLabel');
    if (!overlay || !numberElement || !labelElement) return;

    overlay.hidden = false;
    const sequence = ['3', '2', '1', 'GO'];
    let index = 0;

    function step() {
      if (!game || game.token !== token || !game.active) return;
      if (index >= sequence.length) {
        overlay.hidden = true;
        beginRound(token);
        return;
      }

      const value = sequence[index];
      index += 1;
      numberElement.textContent = value;
      numberElement.classList.toggle('is-go', value === 'GO');
      numberElement.classList.remove('is-pop');
      void numberElement.offsetWidth;
      numberElement.classList.add('is-pop');
      labelElement.textContent = value === 'GO' ? 'Calculate' : 'Get ready';

      if (value === 'GO') playGo();
      else playTick();

      game.countdownTimers.push(
        window.setTimeout(step, value === 'GO' ? 520 : 700)
      );
    }

    step();
  }

  function beginRound(token) {
    if (!game || game.token !== token) return;
    game.phase = 'playing';
    game.locked = false;
    nextQuestion(token);
  }

  /** Stop only the current question's countdown, keeping the run alive. */
  function stopQuestionTimer() {
    if (!game) return;
    clearInterval(game.tickId);
    clearTimeout(game.endTimer);
    game.tickId = 0;
    game.endTimer = 0;
  }

  function startTimer(token) {
    clearInterval(game.tickId);
    clearTimeout(game.endTimer);

    // Survival mode: every question gets a fresh absolute deadline.
    game.deadline = performance.now() + game.durationMs;
    game.lastAnnounced = null;

    // A 100 ms interval is used instead of requestAnimationFrame because
    // rAF pauses when a window is occluded or backgrounded. Every tick still
    // derives the remaining time from an absolute deadline, so throttling
    // can never add time to a question.
    function tick() {
      if (!game || game.token !== token || !game.active || game.phase !== 'playing') return;
      const left = game.deadline - performance.now();
      renderTimer(Math.max(0, left));
      if (left <= 0) finishGame('timeout');
    }

    game.tickId = window.setInterval(tick, 100);
    tick();

    // Backstop for heavily throttled background timers.
    game.endTimer = window.setTimeout(() => {
      if (!game || game.token !== token || !game.active || game.phase !== 'playing') return;
      renderTimer(0);
      finishGame('timeout');
    }, game.durationMs + 60);
  }

  function renderTimer(leftMs) {
    if (!game) return;
    const seconds = Math.ceil(leftMs / 1000);
    const timerText = $('#timerText');
    const track = $('#timeTrack');
    const timerCard = $('#timerCard');
    const criticalThreshold = Math.min(3000, game.durationMs * 0.35);
    const critical = leftMs <= criticalThreshold;
    const warning = !critical && leftMs <= game.durationMs * 0.5;

    if (timerText && timerText.textContent !== String(seconds)) {
      timerText.textContent = String(seconds);
    }

    if (track) {
      track.setAttribute('aria-valuenow', String(Math.round(clamp(leftMs / game.durationMs, 0, 1) * 100)));
      $('#timeFill').style.transform = `scaleX(${clamp(leftMs / game.durationMs, 0, 1)})`;
      track.classList.toggle('is-warning', warning);
      track.classList.toggle('is-critical', critical);
    }

    if (timerCard) {
      timerCard.classList.toggle('is-warning', warning);
      timerCard.classList.toggle('is-critical', critical);
    }
    if (timerText) {
      timerText.classList.toggle('is-warning', warning);
      timerText.classList.toggle('is-critical', critical);
    }

    if (seconds <= 10 && seconds > 0 && seconds !== game.lastAnnounced) {
      game.lastAnnounced = seconds;
      const announce = $('#timerAnnounce');
      if (announce) announce.textContent = `${seconds} seconds left`;
    }
  }

  function nextQuestion(token) {
    if (!game || game.token !== token || game.phase !== 'playing' || !game.active) return;
    const question = generateQuestion(game.config, game.recentKeys, game.opBag);
    game.current = question;
    game.presented += 1;
    game.locked = false;
    renderQuestion(question);
    game.answerStart = performance.now();
    startTimer(token);
    updateHud();
    setControlsEnabled(true);
  }

  function renderQuestion(question) {
    const operation = OPS[question.op];
    const operationLabel = question.label || (operation ? operation.label : 'Two operations');
    $('#questionMeta').textContent = `Level ${game.config.level} · ${LEVELS[game.config.level].name} · ${operationLabel}`;

    const equation = $('#equation');
    equation.innerHTML = '';
    equation.classList.toggle('is-multi', Boolean(question.tokens));

    if (question.tokens) {
      question.tokens.forEach((token) => {
        const span = document.createElement('span');
        span.textContent = token.text;
        if (token.cls) span.className = token.cls;
        equation.append(span);
      });
      equation.setAttribute('aria-label', question.ariaLabel);
    } else {
      [String(question.a), operation.symbol, String(question.b), '=', '?'].forEach((part, index) => {
        const span = document.createElement('span');
        span.textContent = part;
        if (index === 1) span.className = 'op';
        else if (index === 3) span.className = 'eq';
        else if (index === 4) span.className = 'qmark';
        equation.append(span);
      });
      equation.setAttribute('aria-label', `What is ${question.a} ${operation.spoken} ${question.b}?`);
    }

    const feedback = $('#feedback');
    feedback.textContent = '';
    feedback.className = 'feedback';

    const card = $('#questionCard');
    card.classList.remove('is-entering');
    void card.offsetWidth;
    card.classList.add('is-entering');

    const optionsGrid = $('#optionsGrid');
    const answerForm = $('#answerForm');

    if (game.config.mode === 'mc') {
      answerForm.hidden = true;
      optionsGrid.hidden = false;
      optionsGrid.innerHTML = '';
      question.options.forEach((value, index) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'option-btn';
        button.dataset.value = String(value);
        button.dataset.index = String(index);

        const key = document.createElement('span');
        key.className = 'option-key';
        key.textContent = 'ABCD'[index];
        const valueElement = document.createElement('span');
        valueElement.className = 'option-value';
        valueElement.textContent = String(value);

        button.append(key, valueElement);
        button.setAttribute('aria-label', `Option ${'ABCD'[index]}: ${value}`);
        optionsGrid.append(button);
      });
    } else {
      optionsGrid.hidden = true;
      answerForm.hidden = false;
      const input = $('#answerInput');
      input.value = '';
      input.disabled = false;
      input.classList.remove('is-wrong');
      $('#submitAnswerBtn').disabled = false;

      if (window.matchMedia && window.matchMedia('(pointer: fine)').matches) {
        window.setTimeout(() => {
          if (game && game.active && game.phase === 'playing') input.focus({ preventScroll: true });
        }, 30);
      }
    }

    const status = $('#srStatus');
    if (status) {
      status.textContent = question.tokens
        ? `Question ${game.presented}: ${question.ariaLabel}`
        : `Question ${game.presented}: ${question.a} ${operation.label.toLowerCase()} ${question.b}.`;
    }
  }

  function updateHud() {
    if (!game) return;
    $('#scoreText').textContent = formatNumber(game.score);
    $('#questionNumber').textContent = formatNumber(Math.max(1, game.presented));
    $('#streakText').textContent = formatNumber(game.streak);

    const hot = game.streak >= STREAK_STEP;
    $('#streakCard').classList.toggle('is-hot', hot);
    $('#streakMeter').classList.toggle('is-hot', hot);
    updateStreakDots(game.streak);

    const hint = $('#streakHint');
    if (hint) {
      if (game.streak >= STREAK_STEP * 3) {
        hint.textContent = 'Max bonus active';
      } else {
        const nextIn = STREAK_STEP - (game.streak % STREAK_STEP);
        const nextBonus =
          game.streak < STREAK_STEP
            ? STREAK_BONUS
            : Math.min(STREAK_BONUS_CAP, Math.floor(game.streak / STREAK_STEP) * STREAK_BONUS + STREAK_BONUS);
        hint.textContent = `${nextIn} more for +${nextBonus}`;
      }
    }
  }

  function updateStreakDots(streak) {
    const filled = streak === 0 ? 0 : ((streak - 1) % STREAK_STEP) + 1;
    $$('#streakDots span').forEach((dot, index) => {
      dot.classList.toggle('is-on', index < filled);
    });
  }

  function setControlsEnabled(enabled) {
    $$('#optionsGrid .option-btn').forEach((button) => {
      button.disabled = !enabled;
    });
    const input = $('#answerInput');
    const submit = $('#submitAnswerBtn');
    if (input) input.disabled = !enabled;
    if (submit) submit.disabled = !enabled;
  }

  /** Plain-text expression for the mistake review, e.g. "(4 + 5) × 3". */
  function questionText(question) {
    if (!question) return '';
    if (question.kind === 'multi') {
      return `(${question.a} ${OPS[question.op1].symbol} ${question.b}) ${OPS[question.op2].symbol} ${question.c}`;
    }
    return `${question.a} ${OPS[question.op].symbol} ${question.b}`;
  }

  function recordMiss(question, given) {
    if (!game || !question || game.missed.length >= MISSED_LIMIT) return;
    game.missed.push({
      text: questionText(question),
      answer: question.answer,
      given: given == null ? null : given
    });
  }

  function submitAnswer(rawValue) {
    if (!game || !game.active || game.phase !== 'playing' || game.locked || !game.current) return;
    const raw = String(rawValue == null ? '' : rawValue).trim();
    if (raw === '') return;
    const value = Number(raw);
    if (!Number.isFinite(value)) return;

    const now = performance.now();
    if (now >= game.deadline) {
      finishGame('timeout');
      return;
    }

    // The question is answered, so freeze its countdown during feedback.
    stopQuestionTimer();

    const token = game.token;
    game.locked = true;
    game.phase = 'feedback';
    const elapsed = clamp((now - game.answerStart) / 1000, 0, game.config.duration);
    const isCorrect = value === game.current.answer;

    game.answered += 1;
    game.totalAnswerTime += elapsed;

    if (isCorrect) {
      game.correct += 1;
      game.streak += 1;
      game.bestStreak = Math.max(game.bestStreak, game.streak);
      const bonus = Math.min(STREAK_BONUS_CAP, Math.floor(game.streak / STREAK_STEP) * STREAK_BONUS);
      const points = SCORE_BASE + bonus;
      game.score += points;

      playCorrect();
      markAnswer(value, true);
      showFeedback(true, points, bonus);
      animateScore(points);
      pulseElement($('#scoreText'));
    } else {
      game.wrong += 1;
      recordMiss(game.current, value);
      game.streak = 0;
      playWrong();
      markAnswer(value, false);
      showFeedback(false, 0, 0);
      shakeElement($('#questionCard'));
      if (game.config.mode === 'input') {
        const input = $('#answerInput');
        input.classList.add('is-wrong');
      }
    }

    updateHud();
    setControlsEnabled(false);

    // Short rounds (5 seconds) cannot afford long feedback pauses.
    const quickRound = game.config.duration <= 10;
    const delay = isCorrect ? (quickRound ? 300 : 520) : quickRound ? 550 : 950;
    game.feedbackTimer = window.setTimeout(() => {
      if (!game || game.token !== token || !game.active) return;
      game.phase = 'playing';
      nextQuestion(token);
    }, delay);
  }

  function markAnswer(value, isCorrect) {
    if (!game || game.config.mode !== 'mc') return;
    $$('#optionsGrid .option-btn').forEach((button) => {
      const buttonValue = Number(button.dataset.value);
      if (buttonValue === game.current.answer) button.classList.add('is-correct');
      if (!isCorrect && buttonValue === value) button.classList.add('is-wrong');
      if (buttonValue !== game.current.answer && buttonValue !== value) button.classList.add('is-dim');
      button.disabled = true;
    });
  }

  function showFeedback(isCorrect, points, bonus) {
    const feedback = $('#feedback');
    feedback.innerHTML = '';
    feedback.className = `feedback ${isCorrect ? 'is-correct' : 'is-wrong'}`;

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', isCorrect ? '#i-check' : '#i-x');
    svg.append(use);

    const text = document.createElement('span');
    if (isCorrect) {
      text.textContent = bonus > 0 ? `Correct +${points} (${bonus} streak bonus)` : `Correct +${points}`;
    } else {
      text.textContent = `Not quite. The answer was ${game.current.answer}.`;
    }

    feedback.append(svg, text);
  }

  function animateScore(points) {
    const card = $('#scoreText') ? $('#scoreText').closest('.hud-card') : null;
    if (!card) return;
    const pop = document.createElement('span');
    pop.className = 'score-pop';
    pop.textContent = `+${points}`;
    card.append(pop);
    window.setTimeout(() => pop.remove(), 950);
  }

  function pulseElement(element) {
    if (!element) return;
    element.classList.remove('is-pulsing');
    void element.offsetWidth;
    element.classList.add('is-pulsing');
    window.setTimeout(() => element.classList.remove('is-pulsing'), 480);
  }

  function shakeElement(element) {
    if (!element) return;
    element.classList.remove('is-shaking');
    void element.offsetWidth;
    element.classList.add('is-shaking');
    window.setTimeout(() => element.classList.remove('is-shaking'), 420);
  }

  function clearGameTimers() {
    if (!game) return;
    clearInterval(game.tickId);
    clearTimeout(game.endTimer);
    clearTimeout(game.feedbackTimer);
    game.countdownTimers.forEach((timer) => clearTimeout(timer));
    game.countdownTimers = [];
  }

  function finishGame(reason = 'timeout') {
    if (!game || !game.active || game.phase === 'finished') return;
    const token = game.token;

    game.active = false;
    game.phase = 'finished';
    game.locked = true;
    clearGameTimers();
    if (reason === 'timeout' && game.current) recordMiss(game.current, null);
    $('#countdownOverlay').hidden = true;
    closeModal();
    setControlsEnabled(false);
    renderTimer(0);
    playGameOver();

    const answered = game.answered;
    const accuracy = answered ? (game.correct / answered) * 100 : 0;
    const avgTime = answered ? game.totalAnswerTime / answered : 0;
    const unanswered = Math.max(0, game.presented - answered);

    const result = {
      level: game.config.level,
      mode: game.config.mode,
      operations: game.config.operations.slice(),
      duration: game.config.duration,
      score: game.score,
      correct: game.correct,
      wrong: game.wrong,
      answered,
      unanswered,
      accuracy: Math.round(accuracy * 10) / 10,
      avgTime: Math.round(avgTime * 10) / 10,
      bestStreak: game.bestStreak,
      completed: reason !== 'quit',
      missed: game.missed.slice(0, MISSED_LIMIT),
      reason
    };

    let record = { isNewBest: false, prevBest: 0, isNewAccuracy: false, prevAccuracy: 0 };
    if (answered > 0) record = recordResult(result);

    lastResult = result;
    lastConfig = {
      level: result.level,
      mode: result.mode,
      operations: result.operations.slice(),
      duration: result.duration
    };

    window.setTimeout(() => {
      if (!game || game.token !== token) return;
      renderResults(result, record);
      showScreen('results');
    }, 260);
  }

  function recordResult(result) {
    const key = bestKey(result.level, result.mode);
    const previous = store.bests[key] || null;
    const prevBest = previous ? previous.score : 0;
    const prevAccuracy = previous ? previous.accuracy : 0;
    const isNewBest = result.score > 0 && (!previous || result.score > previous.score);
    const isNewAccuracy = result.accuracy > 0 && (!previous || result.accuracy > previous.accuracy);

    store.bests[key] = {
      score: Math.max(prevBest, result.score),
      accuracy: Math.max(prevAccuracy, result.accuracy),
      avgTime: isNewBest ? result.avgTime : previous ? previous.avgTime : result.avgTime,
      date: new Date().toISOString()
    };

    store.history.unshift({
      id: makeId(),
      date: new Date().toISOString(),
      level: result.level,
      mode: result.mode,
      operations: result.operations.slice(),
      duration: result.duration,
      score: result.score,
      correct: result.correct,
      wrong: result.wrong,
      answered: result.answered,
      unanswered: result.unanswered,
      accuracy: result.accuracy,
      avgTime: result.avgTime,
      bestStreak: result.bestStreak,
      completed: result.completed
    });
    store.history = store.history.slice(0, HISTORY_LIMIT);

    store.stats.games += 1;
    store.stats.totalAnswered += result.answered;
    store.stats.totalCorrect += result.correct;
    store.stats.bestStreak = Math.max(store.stats.bestStreak, result.bestStreak);

    saveStore();
    renderHomeStats();
    renderSetupSummary();

    return { isNewBest, prevBest, isNewAccuracy, prevAccuracy };
  }

  function openExitModal() {
    if (!game || !game.active) return;
    openModal({
      title: 'End this run?',
      body: '<p>The timer keeps running while this dialog is open. If you end now, questions you already answered will still be saved.</p>',
      actions: [
        { label: 'Keep playing', variant: 'ghost', onClick: closeModal },
        {
          label: 'End run',
          variant: 'danger',
          onClick: () => {
            closeModal();
            finishGame('quit');
          }
        }
      ]
    });
  }

  /* ------------------------------------------------------------------ *
   * 8. Results
   * ------------------------------------------------------------------ */
  function renderResults(result, record) {
    const level = LEVELS[result.level];
    const mode = MODES[result.mode];

    $('#resultKicker').textContent = `Level ${result.level} · ${level.name}`;
    $('#results-title').textContent =
      result.reason === 'timeout' ? "Time's up" : result.reason === 'quit' ? 'Run ended early' : 'Run complete';
    $('#resultSubtitle').textContent = `${mode.name} · ${result.duration}s per question`;
    $('#newRecordBadge').hidden = !record.isNewBest;

    const stats = [
      { label: 'Correct', value: formatNumber(result.correct), icon: 'i-check', tone: 'success' },
      { label: 'Wrong', value: formatNumber(result.wrong), icon: 'i-x', tone: 'danger' },
      { label: 'Accuracy', value: formatPercent(result.accuracy), icon: 'i-target', tone: 'blue' },
      { label: 'Avg. answer time', value: formatSeconds(result.avgTime), icon: 'i-timer', tone: 'blue' },
      { label: 'Questions answered', value: formatNumber(result.answered), icon: 'i-chart', tone: 'blue' },
      { label: 'Best streak', value: formatNumber(result.bestStreak), icon: 'i-flame', tone: 'orange' }
    ];

    if (result.unanswered > 0) {
      stats.push({ label: 'Unanswered', value: formatNumber(result.unanswered), icon: 'i-history', tone: 'muted' });
    }

    const statsContainer = $('#resultStats');
    statsContainer.innerHTML = '';
    stats.forEach((stat) => {
      const card = document.createElement('div');
      card.className = `stat-card stat-${stat.tone}`;
      card.innerHTML = `
        <span class="stat-label"><svg class="icon" aria-hidden="true"><use href="#${stat.icon}"/></svg>${stat.label}</span>
        <strong>${stat.value}</strong>
      `;
      statsContainer.append(card);
    });

    const best = store.bests[bestKey(result.level, result.mode)];
    $('#resultBest').textContent = best ? formatNumber(best.score) : '—';
    if (record.isNewBest) {
      $('#resultBestNote').textContent =
        record.prevBest > 0
          ? `You beat your previous best of ${formatNumber(record.prevBest)}.`
          : 'Your first score for this setup.';
    } else {
      $('#resultBestNote').textContent =
        record.prevBest > 0
          ? `Your best for this setup is ${formatNumber(record.prevBest)}.`
          : 'No previous record for this setup.';
    }

    renderMissedReview(result);
    renderResultRecent(result);
    animateCount($('#finalScore'), result.score);
    renderHomeStats();
  }

  function renderMissedReview(result) {
    const section = $('#resultMissed');
    const list = $('#missedList');
    const note = $('#missedNote');
    if (!section || !list || !note) return;

    const missed = Array.isArray(result.missed) ? result.missed : [];
    section.hidden = missed.length === 0;
    list.innerHTML = '';
    if (missed.length === 0) return;

    note.textContent = 'What this run answered wrong or left to the clock.';
    missed.forEach((item) => {
      const row = document.createElement('li');

      const equation = document.createElement('span');
      equation.className = 'missed-eq';
      equation.textContent = item.text;

      const you = document.createElement('span');
      you.className = 'missed-you';
      if (item.given == null) {
        you.textContent = 'No answer';
        you.classList.add('is-timeout');
      } else {
        you.textContent = `You: ${item.given}`;
      }

      const correct = document.createElement('span');
      correct.className = 'missed-correct';
      correct.textContent = `Correct: ${item.answer}`;

      row.append(equation, you, correct);
      list.append(row);
    });
  }

  function renderResultRecent(result) {
    const container = $('#resultRecent');
    if (!container) return;
    const entries = store.history
      .filter((entry) => entry.level === result.level && entry.mode === result.mode)
      .slice(0, 3);

    container.innerHTML = '';
    if (entries.length === 0) {
      container.innerHTML = '<p class="muted-note">No runs yet.</p>';
      return;
    }

    entries.forEach((entry) => {
      const row = document.createElement('div');
      row.className = 'mini-history-row';
      const date = document.createElement('span');
      date.textContent = formatDate(entry.date);
      const score = document.createElement('strong');
      score.textContent = formatNumber(entry.score);
      const accuracy = document.createElement('small');
      accuracy.textContent = formatPercent(entry.accuracy);
      row.append(date, score, accuracy);
      container.append(row);
    });
  }

  function animateCount(element, target) {
    if (!element) return;
    clearInterval(countTimer);
    countTimer = 0;

    if (prefersReducedMotion()) {
      element.textContent = formatNumber(target);
      return;
    }

    const start = performance.now();
    const duration = 800;
    element.textContent = '0';
    countTimer = window.setInterval(() => {
      const progress = clamp((performance.now() - start) / duration, 0, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      element.textContent = formatNumber(Math.round(target * eased));
      if (progress >= 1) {
        clearInterval(countTimer);
        countTimer = 0;
        element.textContent = formatNumber(target);
      }
    }, 30);

    // Guarantees the final value even if the interval is throttled.
    window.setTimeout(() => {
      if (countTimer) {
        clearInterval(countTimer);
        countTimer = 0;
        element.textContent = formatNumber(target);
      }
    }, duration + 120);
  }

  /* ------------------------------------------------------------------ *
   * 9. History & stats
   * ------------------------------------------------------------------ */
  function renderHistory() {
    renderOverallStats();
    renderBests();
    renderChart();
    renderHistoryList();
    renderHomeStats();

    const clearButton = $('#clearHistoryBtn');
    if (clearButton) {
      clearButton.disabled = store.history.length === 0 && Object.keys(store.bests).length === 0;
    }
  }

  function renderOverallStats() {
    const accuracy = store.stats.totalAnswered
      ? (store.stats.totalCorrect / store.stats.totalAnswered) * 100
      : 0;
    const stats = [
      { label: 'Games played', value: formatNumber(store.stats.games), icon: 'i-play' },
      { label: 'Questions answered', value: formatNumber(store.stats.totalAnswered), icon: 'i-target' },
      { label: 'Overall accuracy', value: formatPercent(accuracy), icon: 'i-check' },
      { label: 'Best streak', value: formatNumber(store.stats.bestStreak), icon: 'i-flame' }
    ];

    const container = $('#overallStats');
    if (!container) return;
    container.innerHTML = '';
    stats.forEach((stat) => {
      const card = document.createElement('div');
      card.className = 'overall-stat';
      card.innerHTML = `
        <span><svg class="icon" aria-hidden="true"><use href="#${stat.icon}"/></svg>${stat.label}</span>
        <strong>${stat.value}</strong>
      `;
      container.append(card);
    });
  }

  function renderBests() {
    const container = $('#bestsGrid');
    if (!container) return;
    container.innerHTML = '';

    LEVEL_IDS.forEach((level) => {
      const modes = LEVELS[level].inputOnly ? ['input'] : ['mc', 'input'];
      modes.forEach((mode) => {
        const best = store.bests[bestKey(level, mode)];
        const card = document.createElement('div');
        card.className = `best-card${best ? '' : ' is-empty'}`;
        card.innerHTML = `
          <div class="best-head">
            <span class="chip chip-soft">Level ${level}</span>
            <span class="best-mode">${MODES[mode].name}</span>
          </div>
          <strong>${best ? formatNumber(best.score) : '—'}</strong>
          <span class="best-meta">${
            best
              ? `${formatPercent(best.accuracy)} accuracy · ${formatSeconds(best.avgTime)} avg`
              : 'No runs yet'
          }</span>
        `;
        container.append(card);
      });
    });
  }

  function renderChart() {
    const container = $('#scoreChart');
    if (!container) return;
    const entries = store.history.slice(0, 10).reverse();
    container.innerHTML = '';
    container.classList.toggle('is-empty', entries.length === 0);

    if (entries.length === 0) {
      container.innerHTML = '<p class="empty-note">Start a run to see your score trend.</p>';
      return;
    }

    const maxScore = Math.max(...entries.map((entry) => entry.score), 10);
    entries.forEach((entry) => {
      const bar = document.createElement('div');
      bar.className = 'bar';
      bar.title = `${formatDate(entry.date)} · Level ${entry.level} · ${MODES[entry.mode].name} · ${entry.score} pts`;

      const value = document.createElement('span');
      value.className = 'bar-value';
      value.textContent = String(entry.score);

      const track = document.createElement('div');
      track.className = 'bar-track';
      const fill = document.createElement('div');
      fill.className = 'bar-fill';
      fill.style.height = `${Math.max(5, (entry.score / maxScore) * 100)}%`;
      track.append(fill);

      const label = document.createElement('span');
      label.className = 'bar-label';
      label.textContent = `L${entry.level}`;

      bar.append(value, track, label);
      container.append(bar);
    });
  }

  function renderHistoryList() {
    const container = $('#historyList');
    if (!container) return;
    const levelFilter = $('#historyFilterLevel') ? $('#historyFilterLevel').value : 'all';
    const modeFilter = $('#historyFilterMode') ? $('#historyFilterMode').value : 'all';

    const entries = store.history.filter((entry) => {
      const levelMatch = levelFilter === 'all' || String(entry.level) === levelFilter;
      const modeMatch = modeFilter === 'all' || entry.mode === modeFilter;
      return levelMatch && modeMatch;
    });

    container.innerHTML = '';
    if (entries.length === 0) {
      const noRunsAtAll = store.history.length === 0;
      container.innerHTML = `
        <div class="empty-state">
          <p>${noRunsAtAll ? 'No runs yet.' : 'No runs match this filter.'}</p>
          <button class="btn btn-ghost" type="button" data-action="play">Start a run</button>
        </div>
      `;
      return;
    }

    entries.forEach((entry) => {
      const operations = entry.operations
        .map((op) => (OPS[op] ? OPS[op].symbol : ''))
        .filter(Boolean)
        .join(' ');
      const row = document.createElement('div');
      row.className = 'history-row';
      row.innerHTML = `
        <div class="history-main">
          <span class="history-date">${formatDate(entry.date)}</span>
          <span class="history-config">Level ${entry.level} · ${MODES[entry.mode].name}${
            operations ? ` · ${operations}` : ''
          }</span>
        </div>
        <div class="history-score">${formatNumber(entry.score)}<small>pts</small></div>
        <div class="history-meta">${formatPercent(entry.accuracy)} · ${formatSeconds(entry.avgTime)} avg${
          entry.completed ? '' : ' · ended early'
        }</div>
      `;
      container.append(row);
    });
  }

  function openClearHistoryModal() {
    openModal({
      title: 'Clear all local data?',
      body: '<p>This permanently removes your personal bests, run history, and overall stats from this browser. It cannot be undone.</p>',
      actions: [
        { label: 'Cancel', variant: 'ghost', onClick: closeModal },
        {
          label: 'Clear data',
          variant: 'danger',
          onClick: () => {
            store.bests = {};
            store.history = [];
            store.stats = { games: 0, totalAnswered: 0, totalCorrect: 0, bestStreak: 0 };
            saveStore();
            renderHistory();
            renderSetupSummary();
            renderHomeStats();
            closeModal();
            toast('Local data cleared.', 'success');
          }
        }
      ]
    });
  }

  /* ------------------------------------------------------------------ *
   * 10. Event wiring
   * ------------------------------------------------------------------ */
  function bindThemeSoundEvents() {
    const themeToggle = $('#themeToggle');
    if (themeToggle) {
      themeToggle.addEventListener('click', () => {
        const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
        applyTheme(next);
      });
    }

    $$('.js-sound-toggle').forEach((button) => {
      button.addEventListener('click', () => {
        store.settings.sound = !store.settings.sound;
        saveStore();
        updateSoundButtons();
        if (store.settings.sound) playCorrect();
      });
    });

    if (themeQuery && typeof themeQuery.addEventListener === 'function') {
      themeQuery.addEventListener('change', () => {
        if (store.settings.theme === 'system') applyTheme('system', false);
      });
    }
  }

  function bindModalEvents() {
    const closeButton = $('#modalClose');
    const backdrop = $('#modalBackdrop');
    if (closeButton) closeButton.addEventListener('click', closeModal);
    if (backdrop) {
      backdrop.addEventListener('click', (event) => {
        if (event.target === backdrop && modalClosable) closeModal();
      });
    }

    document.addEventListener('keydown', (event) => {
      if (!modalOpen) return;
      if (event.key === 'Escape') {
        if (modalClosable) {
          event.preventDefault();
          closeModal();
        }
        return;
      }
      if (event.key !== 'Tab') return;

      const modal = $('.modal');
      if (!modal) return;
      const focusable = $$(
        'button:not([disabled]):not([hidden]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        modal
      ).filter((element) => element.offsetParent !== null);
      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
  }

  function bindGameEvents() {
    const optionsGrid = $('#optionsGrid');
    if (optionsGrid) {
      optionsGrid.addEventListener('click', (event) => {
        const button = event.target.closest('.option-btn');
        if (!button || button.disabled) return;
        submitAnswer(button.dataset.value);
      });
    }

    const answerForm = $('#answerForm');
    if (answerForm) {
      answerForm.addEventListener('submit', (event) => {
        event.preventDefault();
        const input = $('#answerInput');
        const value = input.value.trim();
        if (value === '') {
          input.classList.remove('is-wrong');
          void input.offsetWidth;
          input.classList.add('is-wrong');
          input.focus();
          return;
        }
        submitAnswer(value);
      });
    }

    const answerInput = $('#answerInput');
    if (answerInput) {
      answerInput.addEventListener('input', () => {
        const cleaned = answerInput.value.replace(/[^\d]/g, '').slice(0, 6);
        if (cleaned !== answerInput.value) answerInput.value = cleaned;
        answerInput.classList.remove('is-wrong');
      });
    }

    const exitButton = $('#gameExitBtn');
    if (exitButton) exitButton.addEventListener('click', openExitModal);

    document.addEventListener('keydown', (event) => {
      if (modalOpen || !game || !game.active || currentScreen !== 'game') return;

      if (event.key === 'Escape') {
        event.preventDefault();
        openExitModal();
        return;
      }

      if (game.phase !== 'playing' || game.config.mode !== 'mc') return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;

      const tag = (event.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || event.target.isContentEditable) return;

      let index = -1;
      if (event.key >= '1' && event.key <= '4') index = Number(event.key) - 1;
      else if (/^[a-dA-D]$/.test(event.key)) index = 'abcd'.indexOf(event.key.toLowerCase());

      if (index < 0) return;
      const button = $$('#optionsGrid .option-btn')[index];
      if (button && !button.disabled) {
        event.preventDefault();
        button.click();
      }
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden || !game || !game.active || game.phase !== 'playing') return;
      const left = game.deadline - performance.now();
      renderTimer(Math.max(0, left));
      if (left <= 0) finishGame('timeout');
    });
  }

  function bindResultsEvents() {
    const playAgain = $('#playAgainBtn');
    if (playAgain) {
      playAgain.addEventListener('click', () => {
        if (lastConfig) {
          startGame({
            level: lastConfig.level,
            mode: lastConfig.mode,
            operations: lastConfig.operations.slice(),
            duration: lastConfig.duration
          });
        } else {
          renderSetupSummary();
          showScreen('setup');
        }
      });
    }

    const changeSetup = $('#changeSetupBtn');
    if (changeSetup) {
      changeSetup.addEventListener('click', () => {
        if (lastResult) applyConfigToSetup(lastResult);
        else renderSetupSummary();
        showScreen('setup');
      });
    }

    const home = $('#resultsHomeBtn');
    if (home) home.addEventListener('click', () => showScreen('home'));
  }

  function bindHistoryEvents() {
    const levelFilter = $('#historyFilterLevel');
    const modeFilter = $('#historyFilterMode');
    if (levelFilter) levelFilter.addEventListener('change', renderHistoryList);
    if (modeFilter) modeFilter.addEventListener('change', renderHistoryList);

    const clearButton = $('#clearHistoryBtn');
    if (clearButton) clearButton.addEventListener('click', openClearHistoryModal);
  }

  function bindChromeEvents() {
    const header = $('#siteHeader');
    const onScroll = () => {
      if (!header) return;
      header.classList.toggle('is-scrolled', window.scrollY > 8);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    const unlock = () => getAudioContext();
    document.addEventListener('pointerdown', unlock, { once: true });
    document.addEventListener('keydown', unlock, { once: true });
  }

  /* ------------------------------------------------------------------ *
   * Self-test: open the page with ?selftest=1 to validate the generator.
   * ------------------------------------------------------------------ */
  function runSelfTest() {
    const failures = [];
    let checks = 0;
    let samples = 0;

    const assert = (condition, message) => {
      checks += 1;
      if (!condition) failures.push(message);
    };

    // The mistake-review formatter must render expressions readably.
    assert(questionText({ a: 4, b: 5, op: 'add' }) === '4 + 5', 'single question text');
    assert(
      questionText({ kind: 'multi', a: 4, b: 5, op1: 'add', op2: 'mul', c: 3 }) === '(4 + 5) × 3',
      'multi question text'
    );

    [1, 2, 3].forEach((level) => {
      const range = LEVELS[level];
      const mode = range.inputOnly ? 'input' : 'mc';

      OP_IDS.forEach((op) => {
        const config = { level, mode, operations: [op], duration: range.duration };
        const recent = [];
        const bag = [];
        let previousKey = null;

        for (let i = 0; i < 2000; i += 1) {
          const question = generateQuestion(config, recent, bag);
          samples += 1;
          const label = `${op} L${level}`;

          assert(question.kind !== 'multi', `${label}: unexpected multi-step question`);
          assert(Number.isInteger(question.a), `${label}: a is not an integer`);
          assert(Number.isInteger(question.b), `${label}: b is not an integer`);
          assert(Number.isInteger(question.answer), `${label}: answer is not an integer`);
          assert(question.answer >= 0, `${label}: negative answer`);
          assert(question.key !== previousKey, `${label}: immediate repeat`);
          previousKey = question.key;

          if (op === 'add') {
            assert(question.a + question.b === question.answer, `${label}: invalid sum`);
            assert(question.a >= range.min && question.a <= range.max, `${label}: a out of range`);
            assert(question.b >= range.min && question.b <= range.max, `${label}: b out of range`);
          } else if (op === 'sub') {
            assert(question.a - question.b === question.answer, `${label}: invalid difference`);
            assert(question.answer >= 0, `${label}: negative difference`);
            assert(question.a >= range.min && question.a <= range.max, `${label}: a out of range`);
            assert(question.b >= range.min && question.b <= range.max, `${label}: b out of range`);
          } else if (op === 'mul') {
            assert(question.a * question.b === question.answer, `${label}: invalid product`);
            assert(question.b >= 2 && question.b <= 9, `${label}: multiplier out of range`);
          } else if (op === 'div') {
            assert(question.b !== 0, `${label}: division by zero`);
            assert(question.a % question.b === 0, `${label}: non-integer division`);
            assert(question.a / question.b === question.answer, `${label}: invalid quotient`);
            assert(question.answer >= range.min && question.answer <= range.max, `${label}: quotient out of range`);
          }

          if (mode === 'mc') {
            assert(Array.isArray(question.options), `${label}: options missing`);
            assert(question.options.length === 4, `${label}: expected 4 options`);
            assert(new Set(question.options).size === 4, `${label}: duplicate options`);
            assert(question.options.includes(question.answer), `${label}: correct answer missing`);
            assert(question.options.every((value) => Number.isInteger(value) && value >= 0), `${label}: invalid option`);
          } else {
            assert(question.options === undefined, `${label}: options should not exist`);
          }
        }
      });
    });

    const multiConfigs = OP_IDS.map((op) => ({ name: op, operations: [op] })).concat([
      { name: 'mixed', operations: OP_IDS.slice() }
    ]);

    multiConfigs.forEach(({ name, operations }) => {
      const config = { level: 1.1, mode: 'input', operations, duration: LEVELS[1.1].duration };
      const recent = [];
      const bag = [];
      let previousKey = null;

      for (let i = 0; i < 2000; i += 1) {
        const question = generateQuestion(config, recent, bag);
        samples += 1;
        const label = `multi ${name}`;

        assert(question.kind === 'multi', `${label}: not a multi-step question`);
        assert(Number.isInteger(question.a), `${label}: a is not an integer`);
        assert(Number.isInteger(question.b), `${label}: b is not an integer`);
        assert(Number.isInteger(question.c), `${label}: c is not an integer`);
        assert(Number.isInteger(question.answer), `${label}: answer is not an integer`);
        assert(question.answer >= 0, `${label}: negative answer`);
        assert(question.key !== previousKey, `${label}: immediate repeat`);
        previousKey = question.key;
        assert(Array.isArray(question.tokens) && question.tokens.length === 9, `${label}: token list is invalid`);
        assert(question.tokens.filter((token) => token.cls === 'op').length === 2, `${label}: expected two operators`);
        assert(operations.includes(question.op1), `${label}: op1 not selected`);
        assert(operations.includes(question.op2), `${label}: op2 not selected`);
        if (name !== 'mixed') {
          assert(question.op1 === name && question.op2 === name, `${label}: operation not honored`);
        }

        let firstValue;
        if (question.op1 === 'add') {
          assert(question.a >= 1 && question.a <= 9, `${label}: first a out of range`);
          assert(question.b >= 1 && question.b <= 9, `${label}: first b out of range`);
          firstValue = question.a + question.b;
        } else if (question.op1 === 'sub') {
          assert(question.a >= 1 && question.a <= 9, `${label}: first a out of range`);
          assert(question.b >= 1 && question.b <= 9, `${label}: first b out of range`);
          assert(question.a >= question.b, `${label}: negative first step`);
          firstValue = question.a - question.b;
        } else if (question.op1 === 'mul') {
          assert(question.a >= 2 && question.a <= 9, `${label}: first a out of range`);
          assert(question.b >= 2 && question.b <= 9, `${label}: first b out of range`);
          firstValue = question.a * question.b;
        } else {
          assert(question.b >= 2 && question.b <= 9, `${label}: divisor out of range`);
          assert(question.a % question.b === 0, `${label}: non-integer first division`);
          firstValue = question.a / question.b;
          assert(firstValue >= 1 && firstValue <= 9, `${label}: first quotient out of range`);
        }

        let expected;
        if (question.op2 === 'add') {
          assert(question.c >= 1 && question.c <= 9, `${label}: second c out of range`);
          expected = firstValue + question.c;
        } else if (question.op2 === 'sub') {
          assert(question.c >= 1 && question.c <= 9, `${label}: second c out of range`);
          assert(firstValue >= question.c, `${label}: negative second step`);
          expected = firstValue - question.c;
        } else if (question.op2 === 'mul') {
          assert(question.c >= 2 && question.c <= 9, `${label}: second c out of range`);
          expected = firstValue * question.c;
        } else {
          assert(question.c >= 2 && question.c <= 9, `${label}: divisor out of range`);
          assert(firstValue % question.c === 0, `${label}: non-integer second division`);
          expected = firstValue / question.c;
        }

        assert(question.answer === expected, `${label}: wrong multi-step answer`);
        assert(question.options === undefined, `${label}: options should not exist`);
      }
    });

    for (let i = 0; i < 10000; i += 1) {
      const value = randomInt(1, 9);
      assert(value >= 1 && value <= 9, 'randomInt produced an out-of-range value');
    }

    console.group('MATH RUSH self-test');
    console.log(`Samples: ${samples}`);
    console.log(`Checks: ${checks}`);
    console.log(`Failures: ${failures.length}`);
    if (failures.length) console.error(failures.slice(0, 25));
    console.groupEnd();

    const panel = document.createElement('div');
    panel.style.cssText =
      'position:fixed;inset:14px;z-index:500;overflow:auto;padding:24px;border-radius:16px;background:#08152b;color:#e8eefb;font:14px/1.6 ui-monospace,SFMono-Regular,Consolas,monospace;box-shadow:0 30px 80px rgba(0,0,0,.5)';
    const heading = document.createElement('h2');
    heading.textContent = failures.length ? 'MATH RUSH self-test: FAILED' : 'MATH RUSH self-test: PASSED';
    heading.style.cssText = `margin:0 0 12px;font-size:20px;color:${failures.length ? '#f87171' : '#4ade80'}`;
    const summary = document.createElement('p');
    summary.textContent = `${samples.toLocaleString()} generated questions · ${checks.toLocaleString()} checks · ${failures.length} failures`;
    summary.style.margin = '0 0 14px';
    const list = document.createElement('pre');
    list.style.cssText = 'white-space:pre-wrap;margin:0';
    list.textContent = failures.length
      ? failures.slice(0, 25).join('\n')
      : 'All generator, range, division, subtraction, multi-step, mode, option, and repeat checks passed.';
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = 'Close';
    close.style.cssText =
      'position:absolute;top:18px;right:18px;padding:8px 14px;border:1px solid #334155;border-radius:8px;background:#0f1b2e;color:#e8eefb;cursor:pointer;font:inherit';
    close.addEventListener('click', () => panel.remove());

    panel.append(heading, summary, list, close);
    document.body.append(panel);
  }

  /* ------------------------------------------------------------------ *
   * 11. Initialisation
   * ------------------------------------------------------------------ */
  function init() {
    applyTheme(store.settings.theme, false);
    updateSoundButtons();
    bindSetupEvents();
    bindGlobalNavigation();
    bindThemeSoundEvents();
    bindModalEvents();
    bindGameEvents();
    bindResultsEvents();
    bindHistoryEvents();
    bindChromeEvents();
    renderSetupSummary();
    renderHomeStats();
    showScreen('home', false);

    if (window.location.search.includes('selftest=1')) {
      runSelfTest();
    }

    // Expose a small debugging surface for local verification.
    window.MathRush = {
      levels: LEVELS,
      levelIds: LEVEL_IDS,
      operations: OPS,
      buildQuestion,
      buildMultiQuestion,
      buildOptions,
      generateQuestion,
      getState: () => (game ? { ...game, config: { ...game.config } } : null),
      getStore: () => store,
      selfTest: runSelfTest
    };
  }

  init();
}());