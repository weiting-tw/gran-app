// Game sounds: WebAudio beeps, no assets needed. Effects name them by id.

/** @type {AudioContext | null} */
let audio = null;

/** @param {number} freq @param {number} [dur] @param {number} [delay] */
function beep(freq, dur = 0.12, delay = 0) {
  try {
    audio = audio || new (window.AudioContext || /** @type {any} */ (window).webkitAudioContext)();
    const t = audio.currentTime + delay;
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = freq; o.type = 'square';
    g.gain.setValueAtTime(0.08, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + dur);
  } catch { /* audio unavailable */ }
}

/** @type {Record<string, () => void>} */
const SOUNDS = {
  hit: () => beep(880), miss: () => beep(220, 0.2), bust: () => { beep(160, 0.3); beep(120, 0.4, 0.15); },
  turnEnd: () => beep(660), undo: () => beep(440), heartbeat: () => { beep(70, 0.1); beep(60, 0.12, 0.16); },
  win: () => [523, 659, 784, 1046].forEach((f, i) => beep(f, 0.18, i * 0.14)),
};

/** Play a sound effect; unknown ids are ignored. @param {string} id */
export function playSound(id) {
  if (Object.hasOwn(SOUNDS, id)) SOUNDS[id]();
}
