// Plays the game's sounds (web/ui/cues.js) with Web Audio, and speaks short lines.
// Mute is remembered in localStorage. Nothing here throws: without audio the game just plays silently.

import { ARCADE_KIT, cue } from './cues.js';

/** @typedef {import('./cues.js').Note} Note */
/** @typedef {import('./cues.js').CueInfo} CueInfo */

export const MUTE_KEY = 'granboard.muted';
const FLOOR = 0.0001; // exponential ramps can't reach zero

/** One second of white noise, made once per audio context. @type {WeakMap<BaseAudioContext, AudioBuffer>} */
const noiseBuffers = new WeakMap();
/** @param {BaseAudioContext} ctx */
function whiteNoise(ctx) {
  let buffer = noiseBuffers.get(ctx);
  if (!buffer) {
    buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    noiseBuffers.set(ctx, buffer);
  }
  return buffer;
}

/** The limiter opens up from silence in this time; a sound right at its start would come out faint. */
export const WARM_UP = 0.25;

/**
 * Where every note ends up: a limiter, so a triple, a call and a fanfare on top of each other
 * never crackle. One per page. @param {BaseAudioContext} ctx
 */
export function createLimiter(ctx) {
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -12;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.12;
  limiter.connect(ctx.destination);
  return limiter;
}

/** Put a cue's notes on the clock. @param {BaseAudioContext} ctx @param {AudioNode} out @param {Note[]} notes @param {number} at */
export function schedule(ctx, out, notes, at) {
  for (const { kind = 'tone', freq, to, dur = 0.12, delay = 0, type = 'sine', filter = 'bandpass', gain = 0.18, attack = 0.008 } of notes) {
    const t = at + delay;
    const env = ctx.createGain();
    env.gain.setValueAtTime(FLOOR, t);
    env.gain.exponentialRampToValueAtTime(Math.max(FLOOR, gain), t + Math.min(attack, dur / 2));
    env.gain.exponentialRampToValueAtTime(FLOOR, t + dur);
    env.connect(out);
    /** @type {AudioScheduledSourceNode} */
    let source;
    /** @type {AudioParam} */
    let pitch;
    if (kind === 'noise') {
      const src = ctx.createBufferSource();
      src.buffer = whiteNoise(ctx);
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = filter;
      pitch = f.frequency;
      src.connect(f).connect(env);
      source = src;
    } else {
      const osc = ctx.createOscillator();
      osc.type = type;
      pitch = osc.frequency;
      osc.connect(env);
      source = osc;
    }
    pitch.setValueAtTime(freq, t);
    if (to) pitch.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    source.start(t);
    source.stop(t + dur + 0.02);
  }
}

/**
 * @param {{ getItem: (k: string) => string | null, setItem: (k: string, v: string) => void } | null} store
 */
export function createSound(store) {
  /** @type {AudioContext | null} */
  let ctx = null;
  /** @type {AudioNode | null} */
  let limiter = null;
  /** what is playing now goes through here, so stop() can cut it @type {GainNode | null} */
  let bus = null;
  let kit = ARCADE_KIT;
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

  /** Fade out whatever is still playing or waiting to play. */
  function stop() {
    if (!ctx || !bus) return;
    const old = bus;
    bus = null;
    try {
      old.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
      setTimeout(() => old.disconnect(), 200);
    } catch { /* audio unavailable */ }
  }

  return {
    /** @param {string} id see web/ui/cues.js; unknown ids are ignored @param {CueInfo} [info] @param {number} [delay] seconds */
    play(id, info = {}, delay = 0) {
      const notes = cue(id, kit, info);
      const a = notes.length ? audio() : null;
      if (!a) return;
      try {
        if (!limiter) limiter = createLimiter(a);
        if (!bus) {
          bus = a.createGain();
          bus.connect(limiter);
        }
        schedule(a, bus, notes, Math.max(a.currentTime, WARM_UP) + delay);
      } catch { /* audio unavailable */ }
    },
    stop,
    /** The theme's own sound. @param {import('./cues.js').Kit} next */
    setKit(next) { kit = next; },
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
      if (on) stop(); // nothing left over to finish when the sound comes back on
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
