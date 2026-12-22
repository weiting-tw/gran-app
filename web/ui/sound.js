// Game sounds synthesised with Web Audio: no audio files, so they work offline on the Pi.
// Effects name them by id; a hit's sound depends on the dart (single / double / triple / bull).
// Mute is remembered in localStorage.

export const MUTE_KEY = 'granboard.muted';

/**
 * @typedef {object} ToneOpts
 * @property {number} freq       start frequency (Hz)
 * @property {number} [to]       end frequency, swept exponentially
 * @property {number} [dur]      seconds
 * @property {number} [delay]    seconds from now
 * @property {OscillatorType} [type]
 * @property {number} [gain]
 */

/**
 * @param {{ getItem: (k: string) => string | null, setItem: (k: string, v: string) => void } | null} store
 */
export function createSound(store) {
  /** @type {AudioContext | null} */
  let ctx = null;
  let muted = false;
  try { muted = store?.getItem(MUTE_KEY) === '1'; } catch { /* storage blocked */ }

  /** @returns {AudioContext | null} */
  function audio() {
    if (muted) return null;
    if (typeof window === 'undefined') return null;
    try {
      const AC = window.AudioContext || /** @type {any} */ (window).webkitAudioContext;
      if (!AC) return null;
      ctx = ctx || new AC();
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      return ctx;
    } catch {
      return null;
    }
  }

  /** @param {ToneOpts} o */
  function tone({ freq, to, dur = 0.12, delay = 0, type = 'sine', gain = 0.18 }) {
    const a = audio();
    if (!a) return;
    try {
      const t = a.currentTime + delay;
      const osc = a.createOscillator();
      const g = a.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t);
      if (to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g).connect(a.destination);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    } catch { /* audio unavailable */ }
  }

  /** dull thud of a dart landing */
  const thud = () => tone({ freq: 220, to: 90, dur: 0.12, type: 'triangle', gain: 0.32 });

  return {
    /** single 1, double 2, triple 3: the thud plus a rising chime per multiplier step @param {1 | 2 | 3} mult */
    hit(mult) {
      thud();
      const notes = [880, 1175, 1568].slice(0, mult - 1);
      notes.forEach((f, i) => tone({ freq: f, dur: 0.09, delay: 0.06 + i * 0.06, type: 'square', gain: 0.07 }));
    },
    /** @param {boolean} double */
    bull(double) {
      thud();
      [1319, 1760].forEach((f) => tone({ freq: f, dur: 0.22, delay: 0.05, type: 'triangle', gain: 0.1 }));
      if (double) [2093, 2637].forEach((f, i) => tone({ freq: f, dur: 0.12, delay: 0.2 + i * 0.07, type: 'square', gain: 0.06 }));
    },
    /** a rising run for bulls in a row */
    bullStreak: () => [1047, 1319, 1568, 2093].forEach((f, i) => tone({ freq: f, dur: 0.14, delay: 0.25 + i * 0.09, type: 'triangle', gain: 0.12 })),
    miss: () => tone({ freq: 300, to: 110, dur: 0.3, type: 'triangle', gain: 0.18 }),
    undo: () => tone({ freq: 620, to: 380, dur: 0.1, type: 'square', gain: 0.07 }),
    change: () => { tone({ freq: 523, dur: 0.08, type: 'triangle', gain: 0.12 }); tone({ freq: 784, dur: 0.1, delay: 0.08, type: 'triangle', gain: 0.12 }); },
    turnEnd: () => tone({ freq: 660, dur: 0.1, type: 'sine', gain: 0.1 }),
    bust: () => { tone({ freq: 160, dur: 0.3, type: 'square', gain: 0.08 }); tone({ freq: 120, dur: 0.4, delay: 0.15, type: 'square', gain: 0.08 }); },
    heartbeat: () => { tone({ freq: 70, dur: 0.1, gain: 0.35 }); tone({ freq: 60, dur: 0.12, delay: 0.16, gain: 0.35 }); },
    win: () => [523, 659, 784, 1046].forEach((f, i) => tone({ freq: f, dur: 0.22, delay: i * 0.14, type: 'triangle', gain: 0.14 })),
    /**
     * Say a short line out loud, if this device has a Chinese voice (a bare Pi has none:
     * the sound and the big text still make the call).
     * @param {string} text
     */
    say(text) {
      if (muted || typeof window === 'undefined' || !window.speechSynthesis) return;
      try {
        const synth = window.speechSynthesis;
        const zh = synth.getVoices().filter((v) => /^(zh|cmn)/i.test(v.lang));
        if (!zh.length) return;
        const line = new SpeechSynthesisUtterance(text);
        line.voice = zh.find((v) => /TW|Hant/i.test(v.lang)) ?? zh[0];
        line.lang = line.voice.lang;
        line.rate = 1.15;
        synth.cancel(); // the newest call wins; never queue up behind the game
        synth.speak(line);
      } catch { /* speech unavailable */ }
    },
    get muted() { return muted; },
    /** @param {boolean} on */
    setMuted(on) {
      muted = on;
      try { store?.setItem(MUTE_KEY, on ? '1' : '0'); } catch { /* storage blocked */ }
      if (on && ctx) ctx.suspend().catch(() => {});
      if (on && typeof window !== 'undefined') window.speechSynthesis?.cancel();
    },
  };
}

/** @type {ReturnType<typeof createSound> | null} */
let shared = null;

/** The page's one sound player (its mute switch is saved in localStorage). */
export function gameSound() {
  if (!shared) {
    /** @type {Storage | null} */
    let store = null;
    try { store = typeof localStorage === 'undefined' ? null : localStorage; } catch { /* storage blocked */ }
    shared = createSound(store);
    if (typeof window !== 'undefined') window.speechSynthesis?.getVoices(); // the voice list loads in the background
  }
  return shared;
}

/**
 * Play a sound effect by id; unknown ids are ignored.
 * @param {string} id
 * @param {{ section?: number, segType?: string } | null} [dart] the dart that caused a 'hit'
 */
export function playSound(id, dart = null) {
  const s = gameSound();
  if (id === 'hit') {
    if (dart?.section === 25) return s.bull(dart.segType === 'double');
    return s.hit(dart?.segType === 'triple' ? 3 : dart?.segType === 'double' ? 2 : 1);
  }
  /** @type {Record<string, () => void>} */
  const byId = { miss: s.miss, undo: s.undo, change: s.change, turnEnd: s.turnEnd, bust: s.bust, heartbeat: s.heartbeat, win: s.win, bullStreak: s.bullStreak };
  if (Object.hasOwn(byId, id)) byId[id]();
}
