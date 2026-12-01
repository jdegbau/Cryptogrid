// End-of-game effects: the result badge, a celebration across the grid,
// canvas confetti for a win, and a quieter reveal for a loss.

const prefersReducedMotion = () =>
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const SVG_NS = 'http://www.w3.org/2000/svg';

const svgEl = (tag, attrs) => {
    const el = document.createElementNS(SVG_NS, tag);
    Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
    return el;
};

// A round badge with a check (win) or a cross (loss). The strokes draw in
// when `animate` is set; otherwise it shows finished.
export const createResultBadge = (kind, animate) => {
    const svg = svgEl('svg', { viewBox: '0 0 64 64', class: `result-badge result-badge-${kind}`, 'aria-hidden': 'true', focusable: 'false' });
    if (animate) svg.classList.add('result-badge-animate');

    if (kind === 'win') {
        const rays = svgEl('g', { class: 'badge-rays' });
        for (let i = 0; i < 8; i++) {
            const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
            rays.appendChild(svgEl('line', {
                x1: 32 + Math.cos(a) * 25, y1: 32 + Math.sin(a) * 25,
                x2: 32 + Math.cos(a) * 30, y2: 32 + Math.sin(a) * 30
            }));
        }
        svg.appendChild(rays);
    }
    svg.appendChild(svgEl('circle', { class: 'badge-disc', cx: 32, cy: 32, r: 22 }));
    svg.appendChild(svgEl('circle', { class: 'badge-ring', cx: 32, cy: 32, r: 22, pathLength: 1 }));
    if (kind === 'win') {
        svg.appendChild(svgEl('path', { class: 'badge-mark', d: 'M22 32.5l7 7 13-15', pathLength: 1 }));
    } else {
        svg.appendChild(svgEl('path', { class: 'badge-mark', d: 'M25 25l14 14', pathLength: 1 }));
        svg.appendChild(svgEl('path', { class: 'badge-mark badge-mark-2', d: 'M39 25L25 39', pathLength: 1 }));
    }
    return svg;
};

// --- Grid ---

// Each cell takes a turn, in a diagonal wave from the top-left corner.
const waveGrid = (className, step) => {
    const grid = document.getElementById('grid-cells');
    if (!grid) return;
    const cells = grid.querySelectorAll('.grid-cell');
    cells.forEach(cell => {
        const order = Number(cell.dataset.row) + Number(cell.dataset.col);
        cell.style.setProperty('--wave-delay', `${order * step}ms`);
        cell.classList.remove(className);
        void cell.offsetWidth;
        cell.classList.add(className);
    });
    setTimeout(() => cells.forEach(cell => cell.classList.remove(className)), 7 * step + 1400);
};

// --- Confetti ---

const cssVar = (name, fallback) =>
    getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

const confettiColors = () => [
    cssVar('--accent', '#6236e8'),
    cssVar('--primary-bg', '#6236e8'),
    cssVar('--brand-green', '#11612f'),
    '#2fbf71',
    '#ffc93c',
    '#ff7a59',
    '#ff5fa2',
    '#4cc9f0'
];

const rand = (min, max) => min + Math.random() * (max - min);

// One full-screen canvas at a time. `step(ctx, dt, elapsedMs, w, h)` draws
// a frame and returns how many particles are still going; at zero the
// canvas goes away.
let activeCanvas = null;

const runCanvas = (step) => {
    activeCanvas?.stop();

    const canvas = document.createElement('canvas');
    canvas.className = 'confetti-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.appendChild(canvas);
    const ctx = canvas.getContext('2d');
    if (!ctx) { canvas.remove(); return; }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
        canvas.width = Math.round(window.innerWidth * dpr);
        canvas.height = Math.round(window.innerHeight * dpr);
    };
    resize();
    window.addEventListener('resize', resize);

    let last = performance.now();
    let elapsed = 0;
    let frame;

    const stop = () => {
        cancelAnimationFrame(frame);
        window.removeEventListener('resize', resize);
        canvas.remove();
        if (activeCanvas?.canvas === canvas) activeCanvas = null;
    };

    const tick = (now) => {
        const dt = Math.min((now - last) / 1000, 1 / 30);
        last = now;
        elapsed += dt * 1000;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
        if (step(ctx, dt, elapsed, window.innerWidth, window.innerHeight) === 0) stop();
        else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    activeCanvas = { canvas, stop };
};

const screenScale = () => Math.min(1.25, Math.max(0.75, window.innerWidth / 700));

// `particles` start at their `delay` (ms) and live for `life` (s).
const isLive = (p, elapsed, h) => {
    if (elapsed < p.delay) return 'waiting';
    const t = (elapsed - p.delay) / 1000;
    return t <= p.life && p.y <= h + 40 ? t : null;
};

const launchConfetti = (bursts, colors = confettiColors()) => {
    const particles = [];
    const scale = screenScale();

    // `burst`: where, which way, how wide a spread, how many, how fast, and when.
    bursts.forEach(({ x, y, angle, spread, count, speed, delay = 0 }) => {
        for (let i = 0; i < count; i++) {
            const a = angle + rand(-spread / 2, spread / 2);
            const v = speed * scale * rand(0.45, 1);
            const shape = Math.random();
            particles.push({
                x, y,
                vx: Math.cos(a) * v,
                vy: Math.sin(a) * v,
                delay: delay + rand(0, 60),
                kind: shape < 0.55 ? 'rect' : shape < 0.8 ? 'ribbon' : 'dot',
                w: rand(7, 12) * scale,
                h: rand(4, 7) * scale,
                color: colors[(Math.random() * colors.length) | 0],
                rot: rand(0, Math.PI * 2),
                vrot: rand(-8, 8),
                flip: rand(0, Math.PI * 2),
                vflip: rand(6, 14),
                sway: rand(0, Math.PI * 2),
                drag: rand(0.968, 0.978),
                fall: rand(150, 240) * scale,
                life: rand(3.2, 4.4)
            });
        }
    });

    const gravity = 1100 * scale;

    runCanvas((ctx, dt, elapsed, w, h) => {
        let alive = 0;
        for (const p of particles) {
            const t = isLive(p, elapsed, h);
            if (t === 'waiting') { alive++; continue; }
            if (t === null) continue;
            alive++;

            // Air drag slows the launch, then pieces flutter down at a
            // capped speed instead of dropping like stones.
            const drag = Math.pow(p.drag, dt * 60);
            p.vx *= drag;
            p.vy = (p.vy + gravity * dt) * drag;
            p.vy = Math.min(p.vy, p.fall);
            p.sway += dt * 3;
            p.x += (p.vx + Math.sin(p.sway) * 30 * scale) * dt;
            p.y += p.vy * dt;
            p.rot += p.vrot * dt;
            p.flip += p.vflip * dt;

            const fade = Math.min(1, (p.life - t) / 0.6);
            const facing = Math.cos(p.flip);
            ctx.save();
            ctx.globalAlpha = Math.max(0, fade);
            ctx.translate(p.x, p.y);
            ctx.rotate(p.rot);
            ctx.fillStyle = p.color;
            ctx.strokeStyle = p.color;
            if (p.kind === 'dot') {
                ctx.scale(1, Math.abs(facing) * 0.6 + 0.4);
                ctx.beginPath();
                ctx.arc(0, 0, p.h * 0.6, 0, Math.PI * 2);
                ctx.fill();
            } else if (p.kind === 'ribbon') {
                ctx.lineWidth = p.h * 0.45;
                ctx.lineCap = 'round';
                ctx.beginPath();
                const len = p.w * 1.6;
                ctx.moveTo(-len / 2, 0);
                ctx.bezierCurveTo(-len / 6, -p.h * 1.4 * facing, len / 6, p.h * 1.4 * facing, len / 2, 0);
                ctx.stroke();
            } else {
                ctx.scale(1, facing);
                ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
                // The back face catches less light.
                if (facing < 0) {
                    ctx.fillStyle = 'rgba(0,0,0,0.18)';
                    ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
                }
            }
            ctx.restore();
        }
        return alive;
    });
};

// --- Seasonal win effects ---

// Snow drifts down over the whole screen, thicker for a bigger win.
const launchSnow = (amount) => {
    const scale = screenScale();
    const w = window.innerWidth;
    const color = cssVar('--snow', '#ffffff');
    const flakes = Array.from({ length: Math.round(140 * amount) }, () => ({
        x: rand(-20, w + 20),
        y: rand(-60, -10),
        r: rand(1.6, 4.2) * scale,
        vy: rand(45, 110) * scale,
        sway: rand(0, Math.PI * 2),
        swayRate: rand(0.8, 1.8),
        swayWidth: rand(12, 36) * scale,
        delay: rand(0, 2600),
        life: rand(4.5, 6.5)
    }));
    runCanvas((ctx, dt, elapsed, width, h) => {
        let alive = 0;
        ctx.fillStyle = color;
        for (const f of flakes) {
            const t = isLive(f, elapsed, h);
            if (t === 'waiting') { alive++; continue; }
            if (t === null) continue;
            alive++;
            f.y += f.vy * dt;
            f.sway += f.swayRate * dt;
            const fade = Math.min(1, t / 0.4, (f.life - t) / 0.8);
            ctx.globalAlpha = Math.max(0, fade) * 0.9;
            ctx.beginPath();
            ctx.arc(f.x + Math.sin(f.sway) * f.swayWidth, f.y, f.r, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.globalAlpha = 1;
        return alive;
    });
};

// A bat: two scalloped wings around a small body. `flap` (-1..1) raises
// and lowers the wingtips.
const drawBat = (ctx, size, flap) => {
    const tip = -size * 0.55 * flap;
    ctx.beginPath();
    ctx.moveTo(0, -size * 0.12);
    for (const side of [1, -1]) {
        ctx.moveTo(0, -size * 0.1);
        ctx.quadraticCurveTo(side * size * 0.45, -size * 0.35 + tip * 0.5, side * size, tip);
        // Scalloped trailing edge, back towards the body.
        ctx.quadraticCurveTo(side * size * 0.8, size * 0.05 + tip * 0.4, side * size * 0.62, size * 0.12 + tip * 0.3);
        ctx.quadraticCurveTo(side * size * 0.45, size * 0.02 + tip * 0.2, side * size * 0.3, size * 0.2 + tip * 0.15);
        ctx.quadraticCurveTo(side * size * 0.15, size * 0.08, 0, size * 0.22);
    }
    ctx.fill();
    // Body and ears.
    ctx.beginPath();
    ctx.ellipse(0, size * 0.02, size * 0.11, size * 0.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-size * 0.09, -size * 0.12);
    ctx.lineTo(-size * 0.07, -size * 0.28);
    ctx.lineTo(-size * 0.01, -size * 0.15);
    ctx.lineTo(size * 0.01, -size * 0.15);
    ctx.lineTo(size * 0.07, -size * 0.28);
    ctx.lineTo(size * 0.09, -size * 0.12);
    ctx.fill();
};

// Bats burst out of the grid and flap away up and off the screen.
const launchBats = (cx, cy, amount) => {
    const scale = screenScale();
    const color = cssVar('--bat', '#2a1f3d');
    const bats = Array.from({ length: Math.round(16 * amount) }, (_, i) => {
        const a = -Math.PI / 2 + rand(-1.25, 1.25);
        const v = rand(170, 320) * scale;
        return {
            x: cx + rand(-30, 30), y: cy + rand(-20, 20),
            vx: Math.cos(a) * v, vy: Math.sin(a) * v,
            size: rand(14, 26) * scale,
            flap: rand(0, Math.PI * 2),
            flapRate: rand(14, 20),
            wobble: rand(0, Math.PI * 2),
            delay: i * rand(25, 55),
            life: rand(2.6, 3.6)
        };
    });
    runCanvas((ctx, dt, elapsed, w, h) => {
        let alive = 0;
        ctx.fillStyle = color;
        for (const b of bats) {
            const t = isLive(b, elapsed, h);
            if (t === 'waiting') { alive++; continue; }
            if (t === null || b.y < -60 || b.x < -60 || b.x > w + 60) continue;
            alive++;
            b.flap += b.flapRate * dt;
            b.wobble += dt * 4;
            // A beat of the wings lifts; between beats the bat drifts.
            b.x += (b.vx + Math.sin(b.wobble) * 40 * scale) * dt;
            b.y += (b.vy - Math.max(0, Math.sin(b.flap)) * 60 * scale) * dt;
            const grow = Math.min(1, t / 0.25);
            const fade = Math.min(1, (b.life - t) / 0.5);
            ctx.save();
            ctx.globalAlpha = Math.max(0, fade);
            ctx.translate(b.x, b.y);
            ctx.rotate(Math.atan2(b.vy, b.vx) + Math.PI / 2);
            drawBat(ctx, b.size * grow, Math.sin(b.flap));
            ctx.restore();
        }
        return alive;
    });
};

// --- Public ---

const FLIP_SETTLE_MS = 900; // the guess flip across the grid (see grid.js)

// How big the win celebration is: MAX_INTENSITY for a first-guess win,
// easing down to 1 for a win on the last guess. Steepest at the start, so
// each guess saved early is worth more than one saved late.
export const MAX_INTENSITY = 4;
export const winIntensity = (guessesUsed, totalGuesses) => {
    if (!(totalGuesses > 1)) return MAX_INTENSITY;
    const used = Math.min(Math.max(Math.round(guessesUsed) || 1, 1), totalGuesses);
    const saved = (totalGuesses - used) / (totalGuesses - 1); // 1 on the first guess, 0 on the last
    return 1 + (MAX_INTENSITY - 1) * Math.pow(saved, 1.5);
};

// The confetti for a win of intensity `n` (1..MAX_INTENSITY): a pop from
// the grid and two cannons from the bottom corners, then, the bigger the
// win, more of everything: cannons from the top, a second barrage, a
// shower across the whole screen and a last pop from the grid.
const winBursts = (n, cx, cy, w, h) => {
    const more = Math.min(n, 2); // the opening volley grows up to twice its size
    const bursts = [
        { x: cx, y: cy, angle: -Math.PI / 2, spread: Math.PI * 2, count: Math.round(70 * more), speed: 650 * (1 + 0.1 * (n - 1)), delay: 180 },
        { x: -10, y: h + 10, angle: -Math.PI / 2 + 0.55, spread: 0.7, count: Math.round(70 * more), speed: 1500, delay: 380 },
        { x: w + 10, y: h + 10, angle: -Math.PI / 2 - 0.55, spread: 0.7, count: Math.round(70 * more), speed: 1500, delay: 380 }
    ];
    if (n >= 1.75) {
        const count = Math.round(55 * Math.min(n - 1, 2));
        bursts.push(
            { x: -10, y: h * 0.25, angle: -0.35, spread: 0.6, count, speed: 1300, delay: 900 },
            { x: w + 10, y: h * 0.25, angle: Math.PI + 0.35, spread: 0.6, count, speed: 1300, delay: 900 }
        );
    }
    if (n >= 2.5) {
        const count = Math.round(60 * (n - 1.5));
        bursts.push(
            { x: -10, y: h + 10, angle: -Math.PI / 2 + 0.4, spread: 0.9, count, speed: 1650, delay: 1500 },
            { x: w + 10, y: h + 10, angle: -Math.PI / 2 - 0.4, spread: 0.9, count, speed: 1650, delay: 1500 }
        );
    }
    if (n >= 3.5) {
        // A shower from above, left to right, then one more pop.
        const drops = 10;
        for (let i = 0; i < drops; i++) {
            bursts.push({ x: (w * (i + 0.5)) / drops, y: -20, angle: Math.PI / 2, spread: 1.2, count: 22, speed: 260, delay: 700 + i * 140 });
        }
        bursts.push({ x: cx, y: cy, angle: -Math.PI / 2, spread: Math.PI * 2, count: 130, speed: 900, delay: 2300 });
    }
    return bursts;
};

// Confetti goes off once the winning guess has flipped in. The cell wave
// waits for `waveAfterMs` (e.g. until solved-line effects end), since both
// animate the same cells. `intensity` (see winIntensity) sets how much of
// it there is. In season (data-season on <html>) the confetti takes the
// season's colors and snow falls or bats fly out as well.
export const playWinEffect = (waveAfterMs = 0, { intensity = 1 } = {}) => {
    if (prefersReducedMotion()) return;
    const n = Math.min(Math.max(intensity, 1), MAX_INTENSITY);
    const season = document.documentElement.dataset.season;
    setTimeout(() => waveGrid('cell-celebrate', 70), Math.max(FLIP_SETTLE_MS, waveAfterMs));
    // A big win gets a second lap of the wave.
    if (n >= 2.5) setTimeout(() => waveGrid('cell-celebrate', 70), Math.max(FLIP_SETTLE_MS, waveAfterMs) + 1700);
    setTimeout(() => {
        const grid = document.getElementById('grid-cells');
        const r = grid?.getBoundingClientRect();
        const cx = r ? r.left + r.width / 2 : window.innerWidth / 2;
        const cy = r ? r.top + r.height / 2 : window.innerHeight / 2;

        if (season === 'winter') {
            launchSnow(n);
            return;
        }
        if (season === 'halloween') {
            launchBats(cx, cy, n);
            return;
        }
        launchConfetti(winBursts(n, cx, cy, window.innerWidth, window.innerHeight));
    }, FLIP_SETTLE_MS);
};

export const playLoseEffect = () => {
    if (prefersReducedMotion()) return;
    const grid = document.getElementById('grid-cells');
    grid?.classList.remove('grid-defeat');
    void grid?.offsetWidth;
    grid?.classList.add('grid-defeat');
    setTimeout(() => grid?.classList.remove('grid-defeat'), 1800);

    document.querySelector('.defeat-vignette')?.remove();
    const vignette = document.createElement('div');
    vignette.className = 'defeat-vignette';
    vignette.setAttribute('aria-hidden', 'true');
    document.body.appendChild(vignette);
    setTimeout(() => vignette.remove(), 2000);

    // Once the answers have flipped in, light them up one after another.
    setTimeout(() => waveGrid('cell-spotlight', 90), FLIP_SETTLE_MS);
};
