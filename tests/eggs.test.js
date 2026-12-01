import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
    sameDigitLine, SAME_DIGIT_LINES, SAME_DIGIT_MIN_CELLS, winFlavor, FIRST_GUESS_WIN, LAST_GUESS_WIN,
    seasonFor, createSequenceMatcher, KONAMI, createTapCounter
} from '../js/eggs.js';

test('eggs: the same digit everywhere gets its own line', () => {
    assert.equal(sameDigitLine(Array(16).fill('7')), 'Bold strategy.');
    assert.equal(sameDigitLine(Array(10).fill(9)), 'Nine out of nine confidence.');
    for (let d = 1; d <= 9; d++) {
        assert.ok(SAME_DIGIT_LINES[d], `a line for ${d}`);
        assert.equal(sameDigitLine(Array(8).fill(String(d))), SAME_DIGIT_LINES[d]);
    }
    assert.equal(sameDigitLine(['7', '7', '7', '8']), null, 'one different digit');
    assert.equal(sameDigitLine(Array(SAME_DIGIT_MIN_CELLS - 1).fill('7')), null, 'too few open cells');
    assert.equal(sameDigitLine([]), null);
});

test('eggs: no emoji in any line', () => {
    const lines = [...Object.values(SAME_DIGIT_LINES), FIRST_GUESS_WIN, LAST_GUESS_WIN];
    for (const line of lines) assert.doesNotMatch(line, /\p{Extended_Pictographic}/u, line);
});

test('eggs: first- and last-guess wins', () => {
    assert.deepEqual(winFlavor(0, 5), { kind: 'first', message: FIRST_GUESS_WIN });
    assert.deepEqual(winFlavor(4, 5), { kind: 'last', message: LAST_GUESS_WIN });
    assert.equal(winFlavor(2, 5).kind, null);
    assert.equal(winFlavor(2, 5).message, null);
});

test('eggs: seasons follow the puzzle date', () => {
    assert.equal(seasonFor('2026-10-23'), null);
    assert.equal(seasonFor('2026-10-24'), 'halloween');
    assert.equal(seasonFor('2026-10-31'), 'halloween');
    assert.equal(seasonFor('2026-11-01'), null);
    assert.equal(seasonFor('2026-12-19'), null);
    assert.equal(seasonFor('2026-12-20'), 'winter');
    assert.equal(seasonFor('2026-12-31'), 'winter');
    assert.equal(seasonFor('2027-01-01'), null);
    assert.equal(seasonFor(null), null);
    assert.equal(seasonFor('nonsense'), null);
});

test('eggs: Konami code', () => {
    const feed = (keys) => {
        const match = createSequenceMatcher(KONAMI);
        return keys.map(match);
    };
    const hits = feed(KONAMI);
    assert.deepEqual(hits, [...Array(KONAMI.length - 1).fill(false), true]);
    // Extra presses first don't spoil it, and capital letters count.
    assert.equal(feed(['ArrowUp', 'x', 'ArrowUp', ...KONAMI.slice(0, -2), 'B', 'A']).at(-1), true);
    // A wrong key in the middle does.
    assert.equal(feed([...KONAMI.slice(0, 5), 'x', ...KONAMI.slice(5)]).includes(true), false);
    // After a match it needs the whole code again.
    const match = createSequenceMatcher(KONAMI);
    KONAMI.forEach(match);
    assert.equal(match('a'), false);
});

test('eggs: seven quick taps', () => {
    const tap = createTapCounter(7, 700);
    const times = [0, 200, 400, 600, 800, 1000];
    times.forEach(t => assert.equal(tap(t), false));
    assert.equal(tap(1200), true, 'the seventh');
    assert.equal(tap(1400), false, 'counts afresh');

    const slow = createTapCounter(7, 700);
    [0, 200, 400, 1500, 1700, 1900, 2100, 2300].forEach(t => assert.equal(slow(t), false));
    assert.equal(slow(2500), false, 'the pause restarted the count: 1500..2500 is only six');
    assert.equal(slow(2700), true, 'the seventh since the pause');
});

test('effects: the win celebration shrinks with each guess it took', async () => {
    const { winIntensity, MAX_INTENSITY } = await import('../js/effects.js');
    const levels = [1, 2, 3, 4, 5].map(n => winIntensity(n, 5));
    assert.equal(levels[0], MAX_INTENSITY, 'first guess: the most');
    assert.equal(levels[4], 1, 'last guess: the usual');
    for (let i = 1; i < levels.length; i++) assert.ok(levels[i] < levels[i - 1], `guess ${i + 1} gets less than guess ${i}`);
    // Each guess saved early is worth more than one saved late.
    assert.ok(levels[0] - levels[1] > levels[3] - levels[4]);
    assert.equal(winIntensity(0, 5), MAX_INTENSITY, 'clamped');
    assert.equal(winIntensity(9, 5), 1, 'clamped');
});
