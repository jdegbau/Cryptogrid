// Easter eggs. Small surprises that never change the result, the stats or
// what gets shared. The pure parts are exported for the tests; the setup
// functions at the bottom wire them into the page.
import { track, EVENTS } from './analytics.js';
import { showToast, showEggToast } from './ui.js';

// --- A guess that is one digit everywhere ---

export const SAME_DIGIT_LINES = Object.freeze({
    1: 'All ones. A lonely strategy.',
    2: "Twos all the way down. It's not a pair of clues.",
    3: "Third time's the charm? Not like this.",
    4: 'Four in every corner. And everywhere else.',
    5: 'Right down the middle. Every single time.',
    6: 'Six of one, half a dozen of the other.',
    7: 'Bold strategy.',
    8: 'Eight is great. This grid, less so.',
    9: 'Nine out of nine confidence.'
});

// Fewer open cells than this and filling them all alike isn't much of a
// statement, so it doesn't count.
export const SAME_DIGIT_MIN_CELLS = 4;

// `values`: the digits entered in the open cells, as strings or numbers.
// Returns the line to show, or null.
export const sameDigitLine = (values) => {
    if (!Array.isArray(values) || values.length < SAME_DIGIT_MIN_CELLS) return null;
    const first = String(values[0]);
    if (!values.every(v => String(v) === first)) return null;
    return SAME_DIGIT_LINES[first] ?? null;
};

// --- How the game was won ---

export const FIRST_GUESS_WIN = 'Pseudo-psychic! Solved on your first guess.';
export const LAST_GUESS_WIN = 'Clutch. Solved on your last guess.';

// `wrongGuesses`: guesses submitted before the winning one.
// Returns { kind, message }: kind is 'first', 'last' or null (a plain win).
export const winFlavor = (wrongGuesses, totalGuesses) => {
    if (wrongGuesses === 0) return { kind: 'first', message: FIRST_GUESS_WIN };
    if (wrongGuesses === totalGuesses - 1) return { kind: 'last', message: LAST_GUESS_WIN };
    return { kind: null, message: null };
};

// The headings over those lines in the Easter-egg toast.
export const WIN_FLAVOR_TITLES = Object.freeze({ first: 'First-guess win', last: 'Last-guess win' });

// The Easter-egg toast for a first- or last-guess win.
export const showWinFlavorToast = (kind) => {
    if (!WIN_FLAVOR_TITLES[kind]) return;
    showEggToast({
        title: WIN_FLAVOR_TITLES[kind],
        message: kind === 'first' ? FIRST_GUESS_WIN : LAST_GUESS_WIN,
        digit: kind === 'first' ? 1 : null,
        duration: 5000
    });
};

// --- Seasons ---

// The puzzle's day ('YYYY-MM-DD', Chicago calendar) to a season: the week
// up to Halloween, and the last part of December. Null the rest of the year.
export const seasonFor = (puzzleDate) => {
    const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(puzzleDate || '');
    if (!m) return null;
    const month = Number(m[1]);
    const day = Number(m[2]);
    if (month === 10 && day >= 24) return 'halloween';
    if (month === 12 && day >= 20) return 'winter';
    return null;
};

// The seasonal colors are CSS variables keyed off data-season on <html>
// (see styles.css); the win effect reads the same attribute.
export const applySeason = (season, root = document.documentElement) => {
    if (season) root.dataset.season = season;
    else delete root.dataset.season;
};

// --- Key sequences and taps ---

export const KONAMI = Object.freeze([
    'ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown',
    'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'
]);

// Feed it keys one at a time; it returns true on the key that completes
// the sequence. It watches the last few keys, so extra presses before the
// sequence (a third ↑, say) don't spoil it. Letters ignore case.
export const createSequenceMatcher = (sequence) => {
    let recent = [];
    return (key) => {
        recent.push(typeof key === 'string' && key.length === 1 ? key.toLowerCase() : key);
        if (recent.length > sequence.length) recent.shift();
        const done = recent.length === sequence.length && recent.every((k, i) => k === sequence[i]);
        if (done) recent = [];
        return done;
    };
};

// Counts quick taps. Returns true on the `count`th tap in a row, where each
// tap comes within `gapMs` of the one before; then starts counting afresh.
export const createTapCounter = (count, gapMs) => {
    let taps = 0;
    let last = -Infinity;
    return (now) => {
        taps = now - last <= gapMs ? taps + 1 : 1;
        last = now;
        if (taps >= count) { taps = 0; last = -Infinity; return true; }
        return false;
    };
};

// --- Page setup ---

const found = (name) => track(EVENTS.EASTER_EGG, { egg_name: name });

// ↑↑↓↓←→←→BA turns on a retro number pad until the page is reloaded.
// Doing it again turns it back off.
export const setupKonami = () => {
    const matches = createSequenceMatcher(KONAMI);
    document.addEventListener('keydown', (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey || !matches(e.key)) return;
        const on = document.body.classList.toggle('retro-keypad');
        if (on) {
            showEggToast({ title: 'Cheat code accepted', message: 'Retro number pad unlocked.' });
            found('konami');
        } else showToast('Back to the modern number pad.');
    });
};

export const TITLE_ALT = 'Sudoku-ish';
const TITLE_TAPS = 7;
const TITLE_TAP_GAP_MS = 700;

// Tap the title seven times quickly: "Pseudoku" becomes "Sudoku-ish".
// Seven more taps put it back.
export const setupTitleTaps = () => {
    const name = document.querySelector('.brand-name');
    if (!name) return;
    const original = name.textContent;
    const tapped = createTapCounter(TITLE_TAPS, TITLE_TAP_GAP_MS);
    name.closest('.brand').addEventListener('click', () => {
        if (!tapped(performance.now())) return;
        const renamed = name.textContent === original;
        name.textContent = renamed ? TITLE_ALT : original;
        if (renamed) {
            showEggToast({ message: 'Pseudo means sort of. So: Sudoku-ish.' });
            found('title_taps');
        } else showToast(`Back to ${original}.`);
    });
};

export const trackEgg = found;
