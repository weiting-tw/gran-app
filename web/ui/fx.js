// One-shot effects over the screens (issue #33): score pops, things flying between
// players, bursts, flashes, confetti, results coming in.
//
// Rules for the Pi 3B: only transform and opacity move (the GPU does those without
// repainting), few pieces at a time, and everything removes itself. Effects never wait
// for anything and never catch a tap: a dart that lands in the middle of one just counts.
// Loops (glow, tremble) are plain CSS in style.css.

const MAX_PIECES = 40; // more than this on screen at once: skip the rest
const GOLD = '#FFD740';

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
  if (box.childElementCount >= MAX_PIECES) return;
  const el = document.createElement('div');
  el.className = cls;
  el.textContent = text;
  el.style.left = `${at.x}px`;
  el.style.top = `${at.y}px`;
  if (color) el.style.setProperty('--fxc', color);
  box.appendChild(el);
  const anim = el.animate(frames, { fill: 'both', ...timing });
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

/** Pieces thrown outwards: a balloon or the bomb going off. @param {Element} el @param {string} color @param {number} [delay] */
export function burst(el, color, delay = 0) {
  if (calm()) return;
  const c = centre(el);
  const reach = Math.max(70, Math.min(150, c.w * 0.6));
  spawn('fx-ring', '', c, [
    { transform: 'translate(-50%, -50%) scale(.2)', opacity: 0.9 },
    { transform: 'translate(-50%, -50%) scale(1.6)', opacity: 0 },
  ], { duration: 420, delay, easing: 'ease-out' }, color);
  const n = 10;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + 0.3;
    const far = reach * (i % 2 ? 1 : 0.7);
    spawn('fx-shard', '', c, [
      { transform: 'translate(-50%, -50%) rotate(0) scale(1)', opacity: 1 },
      { transform: `translate(calc(-50% + ${(Math.cos(a) * far).toFixed(1)}px), calc(-50% + ${(Math.sin(a) * far + 40).toFixed(1)}px)) rotate(${i % 2 ? 220 : -260}deg) scale(.4)`, opacity: 0 },
    ], { duration: 620, delay, easing: 'cubic-bezier(.15, .7, .4, 1)' }, color);
  }
}

/** One soft flash of the whole screen: gold for a great throw, red for a bust. @param {'gold' | 'red'} tone */
export function flash(tone) {
  if (calm()) return;
  spawn(`fx-flash ${tone}`, '', { x: 0, y: 0 }, [{ opacity: 0 }, { opacity: 1, offset: 0.25 }, { opacity: 0 }],
    { duration: 700, easing: 'ease-out' });
}

const CONFETTI = [GOLD, '#FF5252', '#40C4FF', '#69F0AE', '#E040FB'];

/** A light fall of confetti. @param {number} [delay] */
export function confetti(delay = 0) {
  if (calm()) return;
  const w = window.innerWidth;
  const h = window.innerHeight;
  const n = 18;
  for (let i = 0; i < n; i++) {
    const x = (w * (i + 0.5)) / n;
    const sway = (i % 2 ? 1 : -1) * (30 + (i % 5) * 14);
    spawn('fx-confetti', '', { x, y: -20 }, [
      { transform: 'translate(0, 0) rotate(0)', opacity: 1 },
      { transform: `translate(${sway}px, ${h * 0.55}px) rotate(${200 + i * 20}deg)`, opacity: 1, offset: 0.6 },
      { transform: `translate(${-sway / 2}px, ${h + 40}px) rotate(${420 + i * 30}deg)`, opacity: 0.6 },
    ], { duration: 1900 + (i % 6) * 220, delay: delay + (i % 7) * 90, easing: 'linear' }, CONFETTI[i % CONFETTI.length]);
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
