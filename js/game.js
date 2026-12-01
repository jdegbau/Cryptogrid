// Entry point: game state, the submit/check flow, timer, saving and sharing.
import { getPuzzleDate, getPuzzleID, formatTime, msUntilNextPuzzle, formatCountdown, weekdayForPuzzleID, WEEKDAYS } from './date.js';
import { getAnswerGrid } from './encoding.js';
import { readGameState, readAnyGameState, writeGameState, clearGameState, recordResult, readStats, summarizeStats, STATS_VERSION, STATS_KEY } from './storage.js';
import {
    cellKey, editableInputs, renderGrid, renderClues, readUserSolution, readCellStates,
    isSolved, markGuesses, revealAnswers, restoreCells, gridEmojis, gridStates, highlightClues, updateEdited, solvedCells
} from './grid.js';
import { newlySolvedLines, playLineEffects, solvedLines, findLineForRule, LINE_EFFECT_DEMOS } from './lineEffects.js';
import { rollInNumbers } from './rollIn.js';
import { createCellInput, attachGuessPopover, setupKeypad, guessQuality } from './input.js';
import {
    setResultMessage, setEndResult, updateGuessIcons, setupDialog,
    playWinEffect, playLoseEffect, shake, showEggToast, wobbleLastPip, winIntensity
} from './ui.js';
import { setupStatsDialog } from './stats.js';
import { buildResultShare, gameUrl, CELL_EMOJI } from './share.js';
import { describeResultCard } from './shareImage.js';
import { openShareSheet } from './shareSheet.js';
import { setupSettingsDialog } from './settings.js';
import { track, EVENTS, setContextProvider, setTrackingEnabled, inputDevice, displayMode, ruleList, seconds } from './analytics.js';
import { readAdminMode, practicePuzzleID, setupAdmin } from './admin.js';
import {
    sameDigitLine, winFlavor, seasonFor, applySeason, setupKonami, setupTitleTaps, trackEgg, showWinFlavorToast
} from './eggs.js';

const TOTAL_GUESSES = 5;
const WIN_MESSAGE = "Congratulations! You've solved the puzzle!";
const LOSE_MESSAGE = "Game over! You've used all your guesses.";
// Messages under the grid stay on one line, so the grid never changes size.
const LOAD_ERROR = "Today's puzzle couldn't load.";

const storage = window.localStorage;
const HELP_SEEN_KEY = 'pseudokuSeenHelp';

// Admin mode (?admin): a hidden test panel, with tracking off. See js/admin.js.
const admin = readAdminMode(storage);
if (admin) setTrackingEnabled(false);

const state = {
    puzzles: [],
    puzzleID: null,
    puzzleDate: null,
    puzzle: null,       // as stored in grids.json (answer encoded)
    answerGrid: null,   // decoded, kept in memory only
    guessesLeft: TOTAL_GUESSES,
    guessHistory: {},
    focusedCell: null,  // [row, col] of the input with focus
    started: false,     // a digit has been entered (puzzle_start sent)
    firstVisit: false,  // first time this browser has opened the game
    practice: false,    // admin practice game (?puzzle=N): never saved, no stats
    todayID: null       // today's puzzle, even while practicing another
};

// Per-guess counters for analytics, reset after each submit.
const entryCounts = { keyboard: 0, keypad: 0, refused: 0 };
let lastGuessAt = null;  // elapsed ms at the previous submit (or the start)
let lastSavedAt = 0;     // savedAt of the save this tab last wrote or loaded
let shownAt = 0;         // performance.now() when the puzzle was drawn

const $ = (id) => document.getElementById(id);
const guessesFor = (row, col) => state.guessHistory[cellKey(row, col)] || [];

// --- Clock ---
// Wall-clock time from the first digit entered to the end of the game. It
// keeps running while the page is hidden or closed, so the time is the
// same whichever tab or device-wake it is read from. setInterval only
// refreshes the display; the time itself comes from the start timestamp.

const clock = { startedAt: null, finalMs: null, tick: null };

const elapsedMs = () => clock.finalMs ??
    (clock.startedAt !== null ? Math.max(0, Date.now() - clock.startedAt) : 0);
const elapsedSeconds = () => Math.floor(elapsedMs() / 1000);

const showTime = () => { $('timer').textContent = formatTime(elapsedSeconds()); };

// startedAt is an epoch ms timestamp, or null if no digit is in yet.
const startTimer = (startedAt) => {
    clearInterval(clock.tick);
    clock.startedAt = startedAt;
    clock.finalMs = null;
    showTime();
    if (startedAt !== null) clock.tick = setInterval(showTime, 250);
};

const stopTimer = () => {
    if (clock.finalMs === null) clock.finalMs = elapsedMs();
    clearInterval(clock.tick);
    showTime();
};

const resetClock = () => {
    clearInterval(clock.tick);
    clock.startedAt = null;
    clock.finalMs = null;
};

// --- Saving ---

const isGameOver = () => state.guessesLeft <= 0 || isSolved(readUserSolution(), state.answerGrid);

// --- Analytics context ---
// Sent with every data-layer event; see js/analytics.js and docs/tracking.md.

const openCellCount = () => state.puzzle ? state.puzzle.displayGrid.flat().filter(v => v === null).length : 0;
const solvedCellCount = () => document.querySelectorAll('.grid-cell.correct').length;

// Submitted guesses so far: every submit adds one to each cell still open,
// so the longest history is the number of submits.
const guessesSubmitted = () => Math.max(0, ...Object.values(state.guessHistory).map(h => h.length));

const gameStatus = () => {
    if (!state.puzzle || !state.answerGrid) return 'loading';
    if (state.guessesLeft <= 0) return 'lost';
    if (isSolved(readUserSolution(), state.answerGrid)) return 'won';
    return state.started ? 'in_progress' : 'not_started';
};

const analyticsContext = () => {
    const today = state.puzzleDate || getPuzzleDate();
    const summary = summarizeStats(readStats(storage), today);
    const prefs = settings?.get() || {};
    const p = state.puzzle;
    return {
        puzzle: p ? {
            puzzle_id: state.puzzleID,
            puzzle_date: state.puzzleDate,
            difficulty: p.difficulty || null,
            weekday: WEEKDAYS[weekdayForPuzzleID(state.puzzleID)],
            row_rules: ruleList(p.rowRules),
            col_rules: ruleList(p.colRules),
            cells_open: openCellCount()
        } : null,
        game: {
            status: gameStatus(),
            guesses_submitted: guessesSubmitted(),
            guesses_left: state.guessesLeft,
            guesses_total: TOTAL_GUESSES,
            cells_solved: solvedCellCount(),
            time_spent_sec: seconds(elapsedMs())
        },
        player: {
            first_visit: state.firstVisit,
            games_played: summary.played,
            games_won: summary.wins,
            win_rate: Math.round(summary.winRate),
            current_streak: summary.streak,
            best_streak: summary.bestStreak,
            theme: prefs.theme ?? null,
            high_contrast: prefs.highContrast ?? null,
            hide_timer: prefs.hideTimer ?? null
        },
        app: {
            input_device: inputDevice(),
            display_mode: displayMode()
        }
    };
};

// A digit typed or tapped into a cell. The first one starts the puzzle.
const onEntry = (e) => {
    const { source, accepted } = e.detail;
    if (!accepted) { entryCounts.refused++; return; }
    entryCounts[source] = (entryCounts[source] || 0) + 1;
    if (!state.started && gameStatus() === 'not_started') {
        state.started = true;
        if (clock.startedAt === null) startTimer(Date.now());
        track(EVENTS.PUZZLE_START, { entry_source: source, seconds_to_first_entry: seconds(performance.now() - shownAt) });
        saveGame();  // so the start time survives the page being closed
    }
};

// The saved game for today's puzzle, if any. A practice game has none.
const readSaved = () => state.practice ? null : readGameState(storage, { puzzleID: state.puzzleID, puzzleDate: state.puzzleDate });

// Another tab has saved this puzzle since this one last saved or loaded,
// so this tab's board and clock are out of date.
const isStale = (saved) => Boolean(saved) && (saved.savedAt || 0) > lastSavedAt;

// The save slot holds a later day's puzzle, started in another tab while
// this one carried on with an earlier day's. Don't overwrite it.
const laterDaySaved = () => {
    const any = readAnyGameState(storage);
    return Boolean(any && typeof any.puzzleDate === 'string' && any.puzzleDate > state.puzzleDate);
};

// Saved time in ms; older saves only kept whole seconds.
const savedTimeMs = (saved) => Number.isFinite(saved.timeSpentMs) ? saved.timeSpentMs : (saved.timeSpent || 0) * 1000;

const saveGame = () => {
    if (!state.puzzle || state.practice) return;
    // Never overwrite a newer save from another tab with this tab's older
    // board and clock; this tab picks the newer one up when it is shown.
    if (isStale(readSaved()) || laterDaySaved()) return;
    lastSavedAt = Math.max(Date.now(), lastSavedAt + 1);
    writeGameState(storage, {
        guessesLeft: state.guessesLeft,
        timeSpent: elapsedSeconds(),
        timeSpentMs: Math.round(elapsedMs()),
        startedAt: clock.startedAt,
        savedAt: lastSavedAt,
        guessHistory: state.guessHistory,
        currentPuzzle: state.puzzle,
        userSolution: readUserSolution(),
        cellStates: readCellStates(),
        gameOver: isGameOver(),
        puzzleID: state.puzzleID,
        puzzleDate: state.puzzleDate,
        started: state.started
    });
};

// --- Countdown to the next puzzle ---

let countdownTimer = null;
const stopCountdown = () => {
    clearInterval(countdownTimer);
    $('countdown').hidden = true;
};

const startCountdown = () => {
    const el = $('countdown');
    el.hidden = false;
    const update = () => {
        const ms = msUntilNextPuzzle();
        if (ms <= 1000 || getPuzzleDate() !== state.puzzleDate) {
            clearInterval(countdownTimer);
            el.textContent = '';
            const button = document.createElement('button');
            button.className = 'button primary';
            button.textContent = "Play today's puzzle";
            button.addEventListener('click', () => {
                track(EVENTS.NEXT_PUZZLE_CLICK, {});
                window.location.reload();
            });
            el.appendChild(button);
            if (board().style.height) lockBoardSize();  // the button is taller than the line
            return;
        }
        el.textContent = 'Next puzzle in ';
        const time = document.createElement('strong');
        time.textContent = formatCountdown(ms);
        el.appendChild(time);
    };
    clearInterval(countdownTimer);
    update();
    countdownTimer = setInterval(update, 1000);
};

// --- Number pad ---

let keypad = null;

const inputAt = (row, col) => document.querySelector(`.grid-cell input[data-row="${row}"][data-col="${col}"]`);

// Digits from the pad go to the selected cell, if it is still open.
const keypadTarget = () => {
    if (!state.focusedCell) return null;
    const input = inputAt(...state.focusedCell);
    return input && !input.disabled ? input : null;
};

const keypadHistory = (input) => {
    const row = Number(input.dataset.row);
    const col = Number(input.dataset.col);
    return guessesFor(row, col).map(value => ({ value, quality: guessQuality(value, state.answerGrid[row][col]) }));
};

// Select the first open cell (blank ones first) so the pad works straight away.
const focusFirstOpenCell = () => {
    const inputs = editableInputs().filter(i => !i.disabled);
    const target = inputs.find(i => i.value === '') || inputs[0];
    if (target) target.focus({ preventScroll: true });
    else keypad?.update();
};

// --- Drawing ---

const makeInput = (row, col) => createCellInput(row, col, { getGuesses: () => guessesFor(row, col) });

// Clue highlight follows the focused cell; hovering a cell previews its
// clues in the list (pointer devices only).
const setupClueHighlight = (cellDiv, row, col) => {
    cellDiv.addEventListener('focusin', () => {
        state.focusedCell = [row, col];
        highlightClues(row, col);
        keypad?.update();
    });
    // Once the game is over the cells can't take focus, so a tap or click
    // shows that cell's clues instead (given cells too).
    cellDiv.addEventListener('click', () => {
        if (!isGameOver()) return;
        state.focusedCell = [row, col];
        highlightClues(row, col);
    });
    if (!window.matchMedia('(hover: hover)').matches) return;
    cellDiv.addEventListener('mouseenter', () => highlightClues(row, col, { cards: false }));
    cellDiv.addEventListener('mouseleave', () => {
        if (state.focusedCell) highlightClues(...state.focusedCell, { cards: false });
        else highlightClues(null, { cards: false });
    });
};

const drawPuzzle = () => {
    renderClues(state.puzzle.rowRules, state.puzzle.colRules);
    renderGrid(state.puzzle.displayGrid, {
        createInput: makeInput,
        setupCell: (cellDiv, popover, row, col) => {
            attachGuessPopover(cellDiv, popover, {
                getGuesses: () => guessesFor(row, col),
                getAnswer: () => state.answerGrid[row][col]
            });
            setupClueHighlight(cellDiv, row, col);
            cellDiv.addEventListener('change', () => updateEdited(cellDiv));
        }
    });
    updateGuessIcons(state.guessesLeft, TOTAL_GUESSES);
    const info = $('puzzle-info');
    info.textContent = `Puzzle #${state.puzzleID}`;
    if (state.puzzle.difficulty) {
        const chip = document.createElement('span');
        chip.className = 'difficulty';
        chip.textContent = state.puzzle.difficulty;
        info.append(chip);
    }
    if (state.practice) {
        const chip = document.createElement('span');
        chip.className = 'difficulty practice-chip';
        chip.textContent = 'Practice';
        info.append(chip);
    }
    $('keypad').hidden = false;
    unlockBoardSize();
    highlightClues(null);
};

// --- Keeping the grid's size ---
// The grid fills the height the rest of the game leaves free. At the end
// the number pad gives way to the result, which is a different height, so
// the board is held at the size it has during play: measured with the play
// layout put back for a moment (no paint happens in between). The result
// is designed to fit in the pad's place; if it ever doesn't, the board
// gives up just enough height that the page still never has to scroll.

const board = () => document.querySelector('.board');

const unlockBoardSize = () => {
    board().style.removeProperty('flex');
    board().style.removeProperty('height');
};

const lockBoardSize = () => {
    unlockBoardSize();
    document.body.classList.add('measuring-play-layout');
    const height = board().getBoundingClientRect().height;
    document.body.classList.remove('measuring-play-layout');
    board().style.flex = 'none';
    board().style.height = `${height}px`;
    const overflow = document.documentElement.scrollHeight - window.innerHeight;
    if (overflow > 0) {
        const floor = parseFloat(getComputedStyle(board()).minHeight) || 0;
        board().style.height = `${Math.max(floor, height - overflow)}px`;
    }
};

// Turning a phone or resizing the window changes the size it should be.
// Mobile browser bars showing and hiding only change the height, so only
// a change of width counts.
let lastWidth = window.innerWidth;
window.addEventListener('resize', () => {
    if (window.innerWidth === lastWidth) return;
    lastWidth = window.innerWidth;
    if (board().style.height) lockBoardSize();
});

// --- End of game ---

// `restoring` is true when reloading a game that already ended: show the
// final state without replaying the effects or recording stats again.
const endGame = (won, { restoring = false, celebrateAfterMs = 0 } = {}) => {
    stopTimer();
    $('check-button').hidden = true;
    const shareButton = $('share-button');
    shareButton.hidden = false;
    shareButton.classList.toggle('glow', !restoring);

    // Submitted guesses that weren't the solution; a win adds the winning one.
    const wrongGuesses = TOTAL_GUESSES - state.guessesLeft;
    const guessesUsed = won ? wrongGuesses + 1 : wrongGuesses;
    // A win on the first or the last guess gets its own line (eggs.js).
    const flavor = won ? winFlavor(wrongGuesses, TOTAL_GUESSES) : { kind: null };

    setEndResult(won ? flavor.message || WIN_MESSAGE : LOSE_MESSAGE, won ? 'win' : 'lose', !restoring);
    editableInputs().forEach(input => { input.disabled = true; });
    $('keypad').hidden = true;
    // The clues stay up: tapping a cell still shows its two (see setupClueHighlight).
    highlightClues(null);
    state.focusedCell = null;
    if (document.activeElement && document.activeElement.closest?.('.grid-cell')) shareButton.focus({ preventScroll: true });
    startCountdown();
    lockBoardSize();

    const timeSpent = elapsedSeconds();
    if (!restoring) {
        // The fewer guesses it took, the bigger the party (effects.js).
        if (won) playWinEffect(celebrateAfterMs, { intensity: winIntensity(guessesUsed, TOTAL_GUESSES) }); else playLoseEffect();
        if (flavor.kind === 'last') wobbleLastPip();
        // Once the winning guess has flipped in.
        if (flavor.kind) setTimeout(() => showWinFlavorToast(flavor.kind), 900);
        if (flavor.kind) trackEgg(flavor.kind === 'first' ? 'first_guess_win' : 'last_guess_win');
        if (!state.practice) recordResult(storage, { date: state.puzzleDate, win: won, guessesUsed, timeSpent, v: STATS_VERSION });
        // After recordResult, so the player context includes this game.
        track(EVENTS.PUZZLE_COMPLETE, {
            result: won ? 'win' : 'loss',
            guesses_used: guessesUsed,
            wrong_guesses: wrongGuesses,
            time_spent_sec: timeSpent,
            cells_solved: solvedCellCount(),
            cells_open: openCellCount()
        });
    }

    // Built on click so it follows the current settings.
    const buildShare = () => {
        const { highContrast, hideTimer } = settings.get();
        const fields = {
            puzzleID: state.puzzleID,
            difficulty: state.puzzle.difficulty,
            won,
            wrongGuesses,
            total: TOTAL_GUESSES,
            timeSpent,
            showTime: !hideTimer,
            streak: summarizeStats(readStats(storage), state.puzzleDate).streak,
            url: gameUrl()
        };
        return {
            heading: 'Share your score',
            text: buildResultShare({ ...fields, grid: gridEmojis(state.answerGrid, highContrast ? CELL_EMOJI.highContrast : CELL_EMOJI.standard) }),
            card: describeResultCard({ ...fields, puzzleDate: state.puzzleDate, cells: gridStates(state.answerGrid) }),
            highContrast,
            fileName: `pseudoku-${state.puzzleID}`,
            title: `Pseudoku #${state.puzzleID}`,
            alt: `My Pseudoku #${state.puzzleID} result: the grid's colors, with no numbers`,
            onShare: (method, extra) => track(EVENTS.SHARE, { content_type: 'result', method, result: won ? 'win' : 'loss', ...extra })
        };
    };
    shareButton.onclick = () => openShareSheet(buildShare(), shareButton);
};

// --- Submitting a guess ---

const refuseSubmit = (inputs, message, reason) => {
    track(EVENTS.GUESS_REJECTED, { reason, cells_affected: inputs.length, guess_number: guessesSubmitted() + 1 });
    shake(inputs.map(input => input.closest('.grid-cell')));
    setResultMessage(message);
    inputs[0].focus();
};

const checkSolution = () => {
    const button = $('check-button');
    button.disabled = true;
    const enableAfter = (ms) => setTimeout(() => { button.disabled = false; }, ms);

    const inputs = editableInputs();
    const empty = inputs.filter(input => input.value === '');
    if (empty.length) {
        refuseSubmit(empty, 'Fill in every cell first.', 'incomplete');
        enableAfter(1000);
        return;
    }
    const repeats = inputs.filter(input => guessesFor(Number(input.dataset.row), Number(input.dataset.col)).includes(input.value));
    if (repeats.length) {
        refuseSubmit(repeats, 'Some of those were already tried.', 'repeated_value');
        enableAfter(1000);
        return;
    }

    inputs.forEach(input => {
        const key = cellKey(input.dataset.row, input.dataset.col);
        state.guessHistory[key] = state.guessHistory[key] || [];
        state.guessHistory[key].push(input.value);
    });
    // How this guess scored, counted before the correct cells lock.
    const scored = { correct: 0, hint: 0, incorrect: 0 };
    inputs.forEach(input => {
        scored[guessQuality(input.value, state.answerGrid[Number(input.dataset.row)][Number(input.dataset.col)])]++;
    });
    const solvedBefore = solvedCells();
    markGuesses(state.answerGrid);
    const now = elapsedMs();
    const guessData = {
        guess_number: guessesSubmitted(),
        cells_checked: inputs.length,
        cells_correct: scored.correct,
        cells_close: scored.hint,
        cells_wrong: scored.incorrect,
        seconds_since_last_guess: seconds(now - (lastGuessAt ?? 0)),
        keyboard_entries: entryCounts.keyboard,
        keypad_entries: entryCounts.keypad,
        refused_entries: entryCounts.refused
    };
    lastGuessAt = now;
    Object.keys(entryCounts).forEach(k => { entryCounts[k] = 0; });

    const solved = isSolved(readUserSolution(), state.answerGrid);
    if (!solved) state.guessesLeft--;
    // The same digit in every open cell gets a line of its own (eggs.js).
    const sameDigit = solved ? null : sameDigitLine(inputs.map(input => input.value));
    if (sameDigit) {
        showEggToast({ message: sameDigit, digit: inputs[0].value });
        trackEgg('same_digit');
    }
    // Sent before puzzle_complete, so the guess comes first in reports.
    track(EVENTS.GUESS_SUBMIT, { ...guessData, result: solved ? 'solved' : 'not_solved' });

    if (solved) {
        // The rows and columns the winning guess completed get their moment
        // too. Confetti starts right away; the cell wave waits for them.
        const lineFxMs = playLineEffects(newlySolvedLines(solvedBefore, solvedCells()), state.puzzle, state.answerGrid);
        endGame(true, { celebrateAfterMs: lineFxMs });
    } else {
        updateGuessIcons(state.guessesLeft, TOTAL_GUESSES);
        if (state.guessesLeft <= 0) {
            revealAnswers(state.answerGrid);
            endGame(false);
        } else {
            const left = state.guessesLeft === 1 ? '1 guess left' : `${state.guessesLeft} guesses left`;
            setResultMessage(`Not quite. ${left}.`);
            focusFirstOpenCell();
            // Rows and columns this guess completed get a little moment of
            // their own. A loss has its own effect instead.
            playLineEffects(newlySolvedLines(solvedBefore, solvedCells()), state.puzzle, state.answerGrid);
        }
    }
    keypad?.update();
    enableAfter(3000);
    saveGame();
};

// --- Loading ---

const guessesLeftMessage = () =>
    state.guessesLeft === TOTAL_GUESSES
        ? 'Fill the grid, then submit.'
        : `You have ${state.guessesLeft} guess${state.guessesLeft === 1 ? '' : 'es'} left.`;

const startPuzzle = (puzzle) => {
    state.puzzle = puzzle;
    state.answerGrid = getAnswerGrid(puzzle);
    state.focusedCell = null;
    Object.keys(entryCounts).forEach(k => { entryCounts[k] = 0; });
};

const resumeOrStart = () => {
    resetClock();
    stopCountdown();
    shownAt = performance.now();
    const saved = readSaved();
    if (saved) {
        lastSavedAt = saved.savedAt || 0;
        startPuzzle(saved.currentPuzzle);
        state.guessesLeft = saved.guessesLeft;
        state.guessHistory = saved.guessHistory || {};
        // Saves from before analytics have no flag: any guess means started.
        state.started = saved.started === true || Object.keys(state.guessHistory).length > 0;
        lastGuessAt = savedTimeMs(saved);
        drawPuzzle();
        restoreCells(saved.userSolution, saved.cellStates, state.answerGrid, makeInput, (row, col) => guessesFor(row, col).at(-1));
        if (saved.gameOver) {
            clock.finalMs = savedTimeMs(saved);
            endGame(state.guessesLeft > 0, { restoring: true });
            return 'resumed_finished';
        }
        $('check-button').hidden = false;
        $('share-button').hidden = true;
        setResultMessage(guessesLeftMessage());
        // Saves from before the wall clock have no start time: work one
        // out from the time they had counted.
        startTimer(Number.isFinite(saved.startedAt) ? saved.startedAt
            : state.started ? Date.now() - savedTimeMs(saved) : null);
        focusFirstOpenCell();
        return 'resumed';
    }

    // Only clear an earlier day's save; a later day's (from another tab)
    // is left alone, and this tab won't save over it.
    if (!state.practice && !laterDaySaved()) clearGameState(storage);
    lastSavedAt = 0;
    const puzzle = state.puzzles.find(p => p.id === state.puzzleID);
    if (!puzzle) {
        setResultMessage(LOAD_ERROR);
        return null;
    }
    startPuzzle(puzzle);
    state.guessesLeft = TOTAL_GUESSES;
    state.guessHistory = {};
    state.started = false;
    lastGuessAt = 0;
    drawPuzzle();
    setResultMessage(guessesLeftMessage());
    startTimer(null);
    focusFirstOpenCell();
    return 'new';
};

// Load today's game and report how it opened.
const loadGame = () => {
    const loadState = resumeOrStart();
    if (loadState) {
        // Roll the numbers in only the first time this puzzle opens, not
        // when a saved game is resumed. On a first visit the help sheet
        // covers the grid, so wait for it to close.
        if (loadState === 'new') {
            const help = $('help-modal');
            if (help.open) help.addEventListener('close', rollInNumbers, { once: true });
            else rollInNumbers();
        }
        track(EVENTS.GAME_LOAD, { load_state: loadState, load_time_ms: Math.round(performance.now()) });
    } else {
        track(EVENTS.PUZZLE_LOAD_ERROR, { error_type: 'puzzle_missing', error_message: `No puzzle with id ${state.puzzleID}` });
    }
};

// Admin override: clear all saved data and start today's puzzle afresh.
// Only on a local copy, so it isn't sitting in every player's console.
const isLocal = ['localhost', '127.0.0.1', '[::1]', ''].includes(window.location.hostname);
if (isLocal) window.__PSEUDOKU_ADMIN_RESET = () => {
    try { storage.clear(); } catch (e) { }
    $('check-button').hidden = false;
    $('share-button').hidden = true;
    loadGame();
    console.log('%cPseudoku: FULL game state and all saved data have been reset.', 'color: #6200ea; font-weight: bold;');
};

let settings = null;

// On phones the "All clues" panel would push the page past one screen, so
// it is hidden there and opened as a sheet instead. The clue list moves into
// the sheet while it is open and back afterwards, so highlighting still works.
const setupCluesSheet = () => {
    const dialog = $('clues-modal');
    const groups = document.querySelector('.clues-panel .clue-groups');
    const panel = groups.parentElement;
    setupDialog(dialog, $('clues-button'), [$('clues-close')], () => $('clues-sheet-body').append(groups));
    dialog.addEventListener('close', () => panel.append(groups));
};

const init = async () => {
    // Seasonal colors, from the real day even while practicing.
    applySeason(seasonFor(getPuzzleDate()));
    setupKonami();
    setupTitleTaps();
    setContextProvider(analyticsContext);
    settings = setupSettingsDialog(storage, setupDialog);
    setupStatsDialog(storage, () => state.puzzleDate || getPuzzleDate());
    const help = setupDialog($('help-modal'), $('help-button'), [$('help-close'), $('help-start')]);
    setupCluesSheet();
    keypad = setupKeypad({ getTarget: keypadTarget, getHistory: keypadHistory });
    $('check-button').addEventListener('click', checkSolution);

    // First visit: show how to play once.
    let seenHelp = true;
    try { seenHelp = storage.getItem(HELP_SEEN_KEY) === '1'; } catch (e) { }
    state.firstVisit = !seenHelp;
    if (!seenHelp) {
        try { storage.setItem(HELP_SEEN_KEY, '1'); } catch (e) { }
        help.open(null);
        $('help-modal').addEventListener('close', focusFirstOpenCell, { once: true });
    }

    // Save when the page is hidden (switching tabs or apps); on phones
    // that's often the last chance before it is closed.
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            saveGame();
        } else if (state.puzzle && isStale(readSaved())) {
            // Played on in another tab meanwhile: carry on from there.
            resumeOrStart();
        } else {
            showTime();
        }
    });
    window.addEventListener('pagehide', () => {
        saveGame();
        // Leaving part-way through: the drop-off point for the funnel.
        if (gameStatus() === 'in_progress') track(EVENTS.PUZZLE_EXIT, { exit_type: 'pagehide' });
    });
    document.addEventListener('pseudoku:entry', onEntry);
    window.addEventListener('beforeunload', saveGame);

    try {
        const response = await fetch('grids.json');
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        state.puzzles = await response.json();
    } catch (error) {
        console.error('Error loading puzzles:', error);
        setResultMessage(LOAD_ERROR);
        track(EVENTS.PUZZLE_LOAD_ERROR, { error_type: 'fetch_failed', error_message: String(error?.message || error) });
        return;
    }
    // The puzzle list is needed first: today's ID depends on its length.
    // The page stays on this puzzle while open, even past midnight, so a
    // game in progress can be finished; a reload gets the new day's.
    state.puzzleDate = getPuzzleDate();
    state.puzzleID = getPuzzleID(state.puzzles.length);
    state.todayID = state.puzzleID;
    const practiceID = admin ? practicePuzzleID(window.location, state.puzzles.length) : null;
    if (practiceID) {
        state.puzzleID = practiceID;
        state.practice = true;
    }
    loadGame();
    if (admin) setupAdmin(adminActions());
};

// A win's effects as if it came on guess `n`, for the admin panel.
const demoWinOnGuess = (n) => {
    const flavor = winFlavor(n - 1, TOTAL_GUESSES);
    if (flavor.kind === 'last') wobbleLastPip();
    playWinEffect(0, { intensity: winIntensity(n, TOTAL_GUESSES) });
    if (flavor.kind) setTimeout(() => showWinFlavorToast(flavor.kind), 900);
};

// What the admin panel can do to the game.
const adminActions = () => ({
    todayID: state.todayID,
    currentID: state.puzzleID,
    totalPuzzles: state.puzzles.length,
    practice: state.practice,
    answerGrid: () => state.answerGrid,
    rollIn: rollInNumbers,
    // Every row and column, whether solved or not.
    playLines: () => playLineEffects(solvedLines(state.answerGrid.map(r => r.map(() => true))), state.puzzle, state.answerGrid),
    lineDemos: LINE_EFFECT_DEMOS,
    // One animation: on a line of this puzzle with that kind of clue if
    // there is one, otherwise on row 1 as if it had that clue. Says which.
    playLine: (ruleName) => {
        const line = findLineForRule(state.puzzle, ruleName);
        if (line) {
            playLineEffects([line], state.puzzle, state.answerGrid);
            return `${line.kind === 'row' ? 'Row' : 'Column'} ${line.kind === 'row' ? line.index + 1 : 'ABCD'[line.index]}`;
        }
        const values = state.answerGrid[0];
        const rule = { rule: ruleName, target: ruleName === 'sum' ? values.reduce((a, b) => a + b, 0) : undefined };
        playLineEffects([{ kind: 'row', index: 0 }], { rowRules: [rule], colRules: [] }, state.answerGrid);
        return null;
    },
    playWin: () => playWinEffect(0),
    // A win on guess `n` of TOTAL_GUESSES, with its toast if it has one.
    totalGuesses: TOTAL_GUESSES,
    playWinOnGuess: demoWinOnGuess,
    playFirstGuessWin: () => demoWinOnGuess(1),
    playLastGuessWin: () => demoWinOnGuess(TOTAL_GUESSES),
    setSeason: applySeason,
    playLose: playLoseEffect,
    wipeToday: () => {
        state.practice = true; // stop this page saving the old game on its way out
        clearGameState(storage);
    },
    clearStats: () => { try { storage.removeItem(STATS_KEY); } catch (e) { } }
});

init();
