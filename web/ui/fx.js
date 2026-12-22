// One-shot effects over the screens (issue #33): darts landing, turn totals, score pops, things
// flying between players, bursts, flashes, confetti, results coming in. Colours come from the
// theme's CSS variables, pace and confetti from its motion kit.
//
// Rules for the Pi 3B: only transform and opacity move (the GPU does those without
// repainting), few pieces at a time, and everything removes itself. Effects never wait
// for anything and never catch a tap: a dart that lands in the middle of one just counts.
// Loops (glow, tremble) are plain CSS in style.css.

const MAX_PIECES = 40; // more than this on screen at once: no more flying bits
const BITS = ['fx-shard', 'fx-confetti', 'fx-piece']; // words (T20, the turn's total, who is next) are few and always show
const GOLD = 'var(--accent-gold)';

/** How the current theme moves (web/ui/themes.js). @type {import('./themes.js').MotionKit} */
let motion = { pace: 1, confetti: [GOLD] };
/** @param {import('./themes.js').MotionKit} kit */
export function setMotion(kit) { motion = kit; }

/** The viewer asked the system for less motion. */
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const layer = () => /** @type {HTMLElement} */ (document.getElementById('fx'));

/** @param {Element} el */
function centre(el) {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
}

/**
 * Put a short-lived element on the effect layer, animate it, take it away again.
 * @param {string} cls @param {string} text @param {{ x: number, y: number }} at
 * @param {Keyframe[]} frames @param {KeyframeAnimationOptions} timing
 * @param {string} [color]
 */
function spawn(cls, text, at, frames, timing, color) {
  const box = layer();
  if (BITS.includes(cls) && box.childElementCount >= MAX_PIECES) return;
  const el = document.createElement('div');
  el.className = cls;
  el.textContent = text;
  el.style.left = `${at.x}px`;
  el.style.top = `${at.y}px`;
  if (color) el.style.setProperty('--fxc', color);
  box.appendChild(el);
  run(el, frames, timing);
}

/**
 * Animate a piece on the effect layer at the theme's pace, then take it away. A piece with a
 * delay stays invisible until its turn (#fx > * in style.css), so every set of frames has to
 * say its opacity.
 * @param {Element} el @param {Keyframe[]} frames @param {KeyframeAnimationOptions} timing
 */
function run(el, frames, timing) {
  const o = { fill: /** @type {const} */ ('forwards'), ...timing, duration: Number(timing.duration) * motion.pace };
  // jumps count over the whole effect, so the frames' own easing has to go
  const anim = motion.steps
    ? el.animate(frames.map((f) => ({ ...f, easing: 'linear' })), { ...o, easing: `steps(${motion.steps})` })
    : el.animate(frames, o);
  anim.onfinish = () => el.remove();
  anim.oncancel = () => el.remove();
}

/** Take every running effect off the screen (leaving a game, a new screen). */
export function clearFx() {
  layer().replaceChildren();
}

/** Something just changed here. @param {Element} el @param {number} [from] starting size */
export function pop(el, from = 0.5) {
  if (calm()) return;
  el.animate([{ transform: `scale(${from})` }, { transform: 'scale(1.12)', offset: 0.7 }, { transform: 'scale(1)' }],
    { duration: 280, easing: 'ease-out' });
}

/** New content slides in. @param {Element} el @param {{ delay?: number, x?: number, y?: number, duration?: number }} [o] */
export function slideIn(el, { delay = 0, x = 0, y = 14, duration = 260 } = {}) {
  if (calm()) return;
  el.animate([{ transform: `translate(${x}px, ${y}px)`, opacity: 0 }, { transform: 'translate(0, 0)', opacity: 1 }],
    { duration, delay, easing: 'cubic-bezier(.2, .8, .3, 1)', fill: 'backwards' });
}

/** A mark being drawn on Cricket's table. @param {Element} el @param {boolean} opened the third mark */
export function stamp(el, opened) {
  if (calm()) return;
  el.animate([
    { transform: `scale(${opened ? 2.4 : 1.7}) rotate(-25deg)`, opacity: 0 },
    { transform: 'scale(.9) rotate(4deg)', opacity: 1, offset: 0.7 },
    { transform: 'scale(1) rotate(0)', opacity: 1 },
  ], { duration: opened ? 420 : 300, easing: 'ease-out' });
}

/** Knocked: added on top of the element's own transform. @param {Element} el @param {number} [delay] */
export function shake(el, delay = 0) {
  if (calm()) return;
  const step = (/** @type {number} */ x) => ({ transform: `translateX(${x}px)` });
  el.animate([step(0), step(-12), step(10), step(-7), step(4), step(0)], { duration: 380, delay, composite: 'add' });
}

/** Points rise off a player card. @param {Element} card @param {number} diff @param {boolean} [minusIsGood] for games that count down */
export function floatScore(card, diff, minusIsGood = false) {
  if (calm() || !diff) return;
  const c = centre(card);
  spawn(`fx-float${diff < 0 && !minusIsGood ? ' minus' : ''}`, (diff > 0 ? '+' : '−') + Math.abs(diff), { x: c.x + c.w * 0.3, y: c.y - c.h * 0.22 }, [
    { transform: 'translate(-50%, 10px) scale(.6)', opacity: 0 },
    { transform: 'translate(-50%, -14px) scale(1.1)', opacity: 1, offset: 0.25 },
    { transform: 'translate(-50%, -30px) scale(1)', opacity: 1, offset: 0.7 },
    { transform: 'translate(-50%, -56px) scale(1)', opacity: 0 },
  ], { duration: 1000, easing: 'ease-out' });
}

const FLY_MS = 480;

/** Something travels from one card to another in an arc (the bomb, stolen points). @param {Element} from @param {Element} to @param {string} text */
export function fly(from, to, text) {
  if (calm() || from === to) return;
  const a = centre(from);
  const b = centre(to);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  spawn('fx-fly', text, a, [
    { transform: 'translate(-50%, -50%) scale(.7)', opacity: 0.4 },
    { transform: `translate(calc(-50% + ${dx / 2}px), calc(-50% + ${dy / 2 - 70}px)) scale(1.35)`, opacity: 1, offset: 0.5 },
    { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(.8)`, opacity: 0.9 },
  ], { duration: FLY_MS, easing: 'ease-in-out' });
}

/** A ring opening up. @param {{ x: number, y: number }} at @param {string} color @param {number} size how far it opens @param {number} [delay] */
function ring(at, color, size, delay = 0) {
  spawn('fx-ring', '', at, [
    { transform: 'translate(-50%, -50%) scale(.2)', opacity: 0.9 },
    { transform: `translate(-50%, -50%) scale(${size})`, opacity: 0 },
  ], { duration: 420, delay, easing: 'ease-out' }, color);
}

/** Pieces thrown outwards: a balloon or the bomb going off. @param {Element} el @param {string} color @param {number} [delay] */
export function burst(el, color, delay = 0) {
  if (calm()) return;
  const c = centre(el);
  ring(c, color, 1.6, delay);
  shards(c, color, 10, Math.max(70, Math.min(150, c.w * 0.6)), delay);
}

/** @param {{ x: number, y: number }} at @param {string} color @param {number} n @param {number} reach px @param {number} [delay] */
function shards(at, color, n, reach, delay = 0) {
  n = Math.round(n * (motion.bits ?? 1));
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + 0.3;
    const far = reach * (i % 2 ? 1 : 0.7);
    spawn('fx-shard', '', at, [
      { transform: 'translate(-50%, -50%) rotate(0) scale(1)', opacity: 1 },
      { transform: `translate(calc(-50% + ${(Math.cos(a) * far).toFixed(1)}px), calc(-50% + ${(Math.sin(a) * far + 40).toFixed(1)}px)) rotate(${i % 2 ? 220 : -260}deg) scale(.4)`, opacity: 0 },
    ], { duration: 620, delay, easing: 'cubic-bezier(.15, .7, .4, 1)' }, color);
  }
}

/** One soft flash of the whole screen: gold for a great throw, red for a bust. @param {'gold' | 'red'} tone @param {number} [delay] */
export function flash(tone, delay = 0) {
  if (calm()) return;
  spawn(`fx-flash ${tone}`, '', { x: 0, y: 0 }, [{ opacity: 0 }, { opacity: 1, offset: 0.25 }, { opacity: 0 }],
    { duration: 700, delay, easing: 'ease-out' });
}

/** A light fall of confetti. @param {number} [delay] */
export function confetti(delay = 0) {
  if (calm()) return;
  const w = window.innerWidth;
  const h = window.innerHeight;
  const n = Math.round(18 * (motion.bits ?? 1));
  for (let i = 0; i < n; i++) {
    const x = (w * (i + 0.5)) / n;
    const sway = (i % 2 ? 1 : -1) * (30 + (i % 5) * 14);
    paper(i, { x, y: -20 }, [
      { transform: 'translate(0, 0) rotate(0)', opacity: 1 },
      { transform: `translate(${sway}px, ${h * 0.55}px) rotate(${200 + i * 20}deg)`, opacity: 1, offset: 0.6 },
      { transform: `translate(${-sway / 2}px, ${h + 40}px) rotate(${420 + i * 30}deg)`, opacity: 0.6 },
    ], { duration: 1900 + (i % 6) * 220, delay: delay + (i % 7) * 90, easing: 'linear' });
  }
}

/** One piece of confetti, or the theme's own symbol. @param {number} i @param {{ x: number, y: number }} at @param {Keyframe[]} frames @param {KeyframeAnimationOptions} timing */
function paper(i, at, frames, timing) {
  const symbol = motion.pieces?.[i % motion.pieces.length];
  spawn(symbol ? 'fx-piece' : 'fx-confetti', symbol ?? '', at, frames, timing, motion.confetti[i % motion.confetti.length]);
}

/** Confetti shot up from both bottom corners. @param {number} [delay] */
function cannons(delay = 0) {
  const w = window.innerWidth;
  const h = window.innerHeight;
  for (let i = 0; i < 16 * (motion.bits ?? 1); i++) {
    const side = i % 2 ? -1 : 1;
    const far = side * w * (0.1 + (i >> 1) * 0.045);
    const up = -h * (0.5 + ((i * 5) % 8) * 0.05);
    paper(i, { x: side > 0 ? 0 : w, y: h }, [
      { transform: 'translate(0, 0) rotate(0)', opacity: 1, easing: 'cubic-bezier(.1, .7, .4, 1)' },
      { transform: `translate(${far}px, ${up}px) rotate(${side * 300}deg)`, opacity: 1, offset: 0.45, easing: 'cubic-bezier(.5, 0, .9, .6)' },
      { transform: `translate(${far * 1.35}px, 30px) rotate(${side * 760}deg)`, opacity: 0.8 },
    ], { duration: 1700 + (i % 4) * 160, delay: delay + (i >> 1) * 25 });
  }
}

// ---------- a dart lands

/** @typedef {import('./moments.js').DartTier} DartTier */

/** How much each kind of dart gets: ring size, pieces, a second ring. @type {Record<Exclude<DartTier, 'miss'>, { ring: number, shards: number, twice?: boolean, name: string }>} */
const IMPACT = {
  single: { ring: 0.8, shards: 0, name: '' },
  double: { ring: 1.2, shards: 6, name: 'DOUBLE' },
  triple: { ring: 1.6, shards: 10, twice: true, name: 'TRIPLE' },
  bull: { ring: 1.6, shards: 10, twice: true, name: '' },
  dbull: { ring: 2.2, shards: 14, twice: true, name: '' },
};

/**
 * A dart landed: the area lights up on the on-screen board and its name jumps out. With a real
 * board the on-screen one is away, so it happens at the dart's box under the scores instead.
 * @param {{ svg: SVGSVGElement | null, area: SVGGraphicsElement | null, chip: Element, tier: DartTier, label: string }} o
 */
export function impact({ svg, area, chip, tier, label }) {
  if (calm()) return;
  const color = `var(--hit-${tier})`;
  if (tier === 'miss') {
    shake(chip);
    const c = centre(chip);
    spawn('fx-call miss', 'MISS', c, [
      { transform: 'translate(-50%, -90%) rotate(0)', opacity: 0 },
      { transform: 'translate(-50%, -130%) rotate(-3deg)', opacity: 1, offset: 0.2 },
      { transform: 'translate(-50%, -120%) rotate(-5deg)', opacity: 1, offset: 0.55 },
      { transform: 'translate(-40%, 10%) rotate(14deg)', opacity: 0 },
    ], { duration: 760, easing: 'ease-in' }, color);
    return;
  }
  const look = IMPACT[tier];
  const onBoard = !!svg && !!area && svg.getBoundingClientRect().width > 0;
  if (onBoard) lightUp(svg, area, color);
  const at = centre(onBoard ? area : chip);
  ring(at, color, look.ring);
  if (look.twice) ring(at, color, look.ring * 1.25, 110);
  if (look.shards) shards(at, color, look.shards, tier === 'dbull' ? 150 : 100);
  const big = tier === 'single' ? 1 : tier === 'double' ? 1.25 : 1.5;
  spawn(`fx-call ${tier}`, look.name ? `${look.name}\n${label}` : label, at, [
    { transform: 'translate(-50%, -50%) scale(.3)', opacity: 0 },
    { transform: `translate(-50%, -85%) scale(${big * 1.15})`, opacity: 1, offset: 0.18 },
    { transform: `translate(-50%, -90%) scale(${big})`, opacity: 1, offset: 0.65 },
    { transform: `translate(-50%, -150%) scale(${big * 0.9})`, opacity: 0 },
  ], { duration: tier === 'single' ? 620 : 900, easing: 'ease-out' }, color);
}

/**
 * Light one area of the board for a moment. It is a copy on the effect layer: fading it
 * there does not repaint the board underneath.
 * @param {SVGSVGElement} svg @param {SVGGraphicsElement} area @param {string} color
 */
function lightUp(svg, area, color) {
  const r = svg.getBoundingClientRect();
  const copy = /** @type {SVGSVGElement} */ (svg.cloneNode(false));
  copy.setAttribute('class', 'fx-lit');
  Object.assign(copy.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  copy.style.setProperty('--fxc', color);
  copy.appendChild(area.cloneNode(false));
  layer().appendChild(copy);
  run(copy, [{ opacity: 0 }, { opacity: 1, offset: 0.08 }, { opacity: 0.35, offset: 0.35 }, { opacity: 0.9, offset: 0.5 }, { opacity: 0 }], { duration: 760 });
}

// ---------- a turn ends, the next one begins

/**
 * The turn's total slams down over the three darts, bigger for a better turn.
 * @param {Element} darts @param {string} text @param {import('./moments.js').TurnTier} tier
 */
export function turnTotal(darts, text, tier) {
  if (calm()) return;
  [...darts.children].forEach((d, i) => d.animate(
    [{ transform: 'translateY(0)' }, { transform: 'translateY(-14px)', offset: 0.4 }, { transform: 'translateY(0)' }],
    { duration: 260 * motion.pace, delay: 120 + i * 70, easing: 'ease-out' },
  ));
  layer().querySelectorAll('.fx-total').forEach((el) => el.remove());
  const c = centre(darts);
  const delay = 380;
  spawn(`fx-total t${tier}`, text, c, [
    { transform: 'translate(-50%, -50%) scale(2.2)', opacity: 0 },
    { transform: 'translate(-50%, -50%) scale(.94)', opacity: 1, offset: 0.14 },
    { transform: 'translate(-50%, -50%) scale(1)', opacity: 1, offset: 0.2 },
    { transform: 'translate(-50%, -50%) scale(1)', opacity: 1, offset: 0.82 },
    { transform: 'translate(-50%, -70%) scale(.9)', opacity: 0 },
  ], { duration: 1300 + tier * 150, delay, easing: 'ease-out' });
  if (tier >= 1) ring(c, GOLD, 1.4 + tier * 0.3, delay + 120);
  if (tier >= 2) shards(c, GOLD, 6 + tier * 2, 130 + tier * 20, delay + 120);
}

/**
 * A band sweeps across the screen: who throws next, or that a new round begins.
 * @param {string} text @param {string} sub @param {string} color @param {boolean} [last] the last round
 */
export function band(text, sub, color, last = false) {
  if (calm()) return;
  layer().querySelectorAll('.fx-band').forEach((el) => el.remove()); // players change faster than the band leaves
  spawn(`fx-band${last ? ' last' : ''}`, sub ? `${text}\n${sub}` : text, { x: 0, y: window.innerHeight * 0.42 }, [
    { transform: 'translate(-105%, -50%) skewX(-8deg)', opacity: 1, easing: 'cubic-bezier(.1, .8, .2, 1)' },
    { transform: 'translate(-1%, -50%) skewX(0)', opacity: 1, offset: 0.28 },
    { transform: 'translate(1%, -50%) skewX(0)', opacity: 1, offset: 0.74, easing: 'cubic-bezier(.7, 0, .9, .4)' },
    { transform: 'translate(105%, -50%) skewX(-8deg)', opacity: 1 },
  ], { duration: last ? 1250 : 950 }, color);
}

// ---------- the results

/**
 * The winner's moment: the trophy drops in, the name slams down, rays turn behind them.
 * @param {{ trophy: Element, name: Element, rays: Element, first: Element | undefined }} parts
 * @param {{ delay: number, party: boolean }} o
 */
export function champion({ trophy, name, rays, first }, { delay, party }) {
  if (calm()) return;
  const land = delay + 260;
  // big, but never wider than the screen (a long name, or six joint winners)
  const n = centre(name);
  const room = n.w ? (2 * Math.min(n.x, window.innerWidth - n.x)) / n.w : 1;
  const big = Math.max(1, Math.min(2.4, room * 0.95));
  trophy.animate([
    { transform: 'translateY(-70vh) rotate(-14deg)', opacity: 0, easing: 'cubic-bezier(.5, 0, .9, .6)' },
    { transform: 'translateY(0) scale(1.12, .88)', opacity: 1, offset: 0.45, easing: 'ease-out' },
    { transform: 'translateY(-26px) scale(.96, 1.04)', opacity: 1, offset: 0.68, easing: 'ease-in' },
    { transform: 'translateY(0) scale(1)', opacity: 1 },
  ], { duration: 620, delay, fill: 'backwards' });
  name.animate([
    { transform: `scale(${big})`, opacity: 0 },
    { transform: 'scale(.92)', opacity: 1, offset: 0.6 },
    { transform: 'scale(1)', opacity: 1 },
  ], { duration: 420, delay: land, easing: 'ease-in', fill: 'backwards' });
  rays.animate([
    { transform: 'translate(-50%, -50%) scale(.2) rotate(0)', opacity: 0 },
    { transform: 'translate(-50%, -50%) scale(1) rotate(40deg)', opacity: 1, offset: 0.1 },
    { transform: 'translate(-50%, -50%) scale(1) rotate(300deg)', opacity: 1, offset: 0.85 },
    { transform: 'translate(-50%, -50%) scale(1) rotate(350deg)', opacity: 0 },
  ], { duration: 9000, delay: land, easing: 'linear', fill: 'backwards' });
  if (first) {
    first.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.05)', offset: 0.4 }, { transform: 'scale(1)' }],
      { duration: 420, delay: land + 200, easing: 'ease-out' });
  }
  flash('gold', land + 200);
  if (party) {
    cannons(land + 200);
    confetti(land + 700);
  }
}

/**
 * Play the 'animation' effects a game sent for one event, after the screen was updated.
 * @param {{ id: string, playerId?: string, fromId?: string, text?: string }[]} list
 * @param {{ card: (playerId?: string) => HTMLElement | null, over: boolean }} o
 *   card: a player's card; over: the game just ended (the result screen brings its own confetti)
 */
export function playAnimations(list, { card, over }) {
  const flying = list.some((fx) => fx.id === 'fly');
  for (const fx of list) {
    const el = card(fx.playerId);
    if (fx.id === 'fly') {
      const from = card(fx.fromId);
      if (from && el) fly(from, el, fx.text ?? '');
    } else if (fx.id === 'burst') {
      // whatever flew over has to land first
      const target = el?.querySelector('.meter') ?? el;
      if (el && target) {
        burst(target, el.style.getPropertyValue('--pc') || GOLD, flying ? FLY_MS : 0);
        shake(el, flying ? FLY_MS : 0);
      }
    } else if (fx.id === 'hurt') {
      if (el) shake(el);
    } else if (fx.id === 'bust') {
      flash('red');
      if (el) shake(el);
    } else if (fx.id === 'cheer') {
      flash('gold');
    } else if (fx.id === 'celebrate') {
      flash('gold');
      if (!over) confetti();
    }
  }
}
