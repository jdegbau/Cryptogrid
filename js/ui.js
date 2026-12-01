// Small page-level UI pieces: result line, toast and dialogs. End-game
// effects live in effects.js.
import { track, EVENTS } from './analytics.js';
import { createResultBadge } from './effects.js';

export { playWinEffect, playLoseEffect, winIntensity } from './effects.js';

export const prefersReducedMotion = () =>
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const setResultMessage = (message) => {
    const result = document.getElementById('result');
    result.classList.remove('result-end');
    result.textContent = message;
};

// Result card with a badge on top. `kind` is 'win' or 'lose'; `animate` is
// false when restoring a finished game, so it shows without the entrance.
export const setEndResult = (message, kind, animate) => {
    const result = document.getElementById('result');
    result.classList.add('result-end');
    result.classList.toggle('result-enter', Boolean(animate));
    result.textContent = '';
    const text = document.createElement('span');
    text.className = 'result-text';
    text.textContent = message;
    result.append(createResultBadge(kind, animate), text);
};

let toastTimer;
export const showToast = (message, duration = 2500) => {
    const toast = document.getElementById('toast');
    toast.textContent = message;
    toast.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('visible'), duration);
};

// The louder toast for an Easter egg or a special win: a card that springs
// in under the app bar, with the logo's four squares (showing `digit`, if
// given), a short `title` over the `message`, and a bar that runs down
// until it goes. A tap dismisses it early.
let eggTimer;
export const showEggToast = ({ title = 'Easter egg found', message, digit = null, duration = 4200 }) => {
    const toast = document.getElementById('egg-toast');
    if (!toast) { showToast(message, duration); return; }
    clearTimeout(eggTimer);
    toast.classList.remove('visible');
    toast.textContent = '';

    const mark = document.createElement('span');
    mark.className = 'egg-toast-mark';
    mark.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 4; i++) {
        const tile = document.createElement('i');
        if (digit != null) tile.textContent = String(digit);
        mark.append(tile);
    }
    const body = document.createElement('span');
    body.className = 'egg-toast-body';
    const heading = document.createElement('span');
    heading.className = 'egg-toast-title';
    heading.textContent = title;
    const text = document.createElement('span');
    text.className = 'egg-toast-text';
    text.textContent = message;
    body.append(heading, text);
    const timer = document.createElement('span');
    timer.className = 'egg-toast-timer';
    timer.setAttribute('aria-hidden', 'true');
    toast.style.setProperty('--egg-duration', `${duration}ms`);
    toast.append(mark, body, timer);

    void toast.offsetWidth; // restart the entrance animation
    toast.classList.add('visible');
    const hide = () => { clearTimeout(eggTimer); toast.classList.remove('visible'); };
    toast.onclick = hide;
    eggTimer = setTimeout(hide, duration);
};

// One dot per guess; used guesses fade out.
export const updateGuessIcons = (guessesLeft, totalGuesses) => {
    const used = totalGuesses - guessesLeft;
    const guesses = document.getElementById('errors');
    guesses.textContent = '';
    for (let i = 0; i < totalGuesses; i++) {
        const pip = document.createElement('span');
        pip.className = i < used ? 'guess-pip used' : 'guess-pip';
        pip.setAttribute('aria-hidden', 'true');
        guesses.appendChild(pip);
    }
    const label = document.createElement('span');
    label.className = 'sr-only';
    label.textContent = `${guessesLeft} of ${totalGuesses} guesses left`;
    guesses.appendChild(label);
    guesses.title = `${guessesLeft} of ${totalGuesses} guesses left`;
};

// 'help', 'stats', 'settings', 'clues', 'share' or 'copy', from the dialog's id.
export const dialogName = (dialog) => dialog.id.replace(/-modal$/, '');

// Wire up a <dialog>: open from `openButton`, close from the close button,
// a tap on the backdrop, or Escape; focus goes back to the opener.
export const setupDialog = (dialog, openButton, closeButtons, onOpen) => {
    let opener = null;
    // `from` is null when the game opens it itself (help on a first visit).
    // `trigger` overrides the reported trigger, for dialogs opened from
    // several buttons (the share sheet).
    const open = (from = openButton, trigger = null) => {
        opener = from;
        dialog.showModal();
        onOpen?.();
        track(EVENTS.DIALOG_OPEN, {
            dialog_name: dialogName(dialog),
            trigger: trigger ?? (from === null ? 'auto' : from === openButton ? 'button' : 'fallback')
        });
    };
    openButton?.addEventListener('click', () => open(openButton));
    closeButtons.forEach(btn => btn.addEventListener('click', () => dialog.close()));
    dialog.addEventListener('click', (e) => {
        if (e.target === dialog) dialog.close();
    });
    dialog.addEventListener('close', () => opener?.focus?.());
    return { open };
};

// The guess left over after a win on the last guess gives a little wobble.
// The animation is in styles.css, off when reduced motion is on.
export const wobbleLastPip = () => {
    const pip = [...document.querySelectorAll('#errors .guess-pip:not(.used)')].at(-1);
    if (!pip) return;
    pip.classList.remove('pip-wobble');
    void pip.offsetWidth;
    pip.classList.add('pip-wobble');
    setTimeout(() => pip.classList.remove('pip-wobble'), 1400);
};

export const shake = (elements) => {
    elements.forEach(el => {
        el.classList.add('shake');
        setTimeout(() => el.classList.remove('shake'), 500);
    });
};
