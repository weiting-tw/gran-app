// The game's sounds as data: each cue is a list of notes that web/ui/sound.js plays.
// No audio files, so everything works offline on the Pi. A theme brings its own Kit
// (which waves, what key, how long things ring); the cues themselves stay the same.
// Pure functions, no Web Audio (tests/sound.test.mjs, and e2e/sound.spec.mjs renders them).

/**
 * @typedef {object} Note
 * @property {'tone' | 'noise'} [kind]     a pitched wave (default) or filtered noise (hits, whooshes, cymbals)
 * @property {number} freq                 Hz; for noise: where the filter sits
 * @property {number} [to]                 slide to this frequency
 * @property {number} [dur]                seconds
 * @property {number} [delay]              seconds from the start of the cue
 * @property {OscillatorType} [type]
 * @property {'bandpass' | 'highpass' | 'lowpass'} [filter]
 * @property {number} [gain]
 * @property {number} [attack]             seconds until it is at its loudest
 *
 * @typedef {object} Kit                   what a theme changes about the sound
 * @property {OscillatorType} lead         melodies
 * @property {OscillatorType} spark        small bright notes: doubles, triples
 * @property {OscillatorType} low          bass and thuds
 * @property {number} key                  semitones up or down
 * @property {number} ring                 how long notes ring (1 = as written)
 * @property {number} noise                how loud the noise parts are (1 = as written)
 * @property {number} [level]              how loud the melody waves are: square and sawtooth carry further than triangle (default 1)
 *
 * @typedef {{ tier?: import('./moments.js').DartTier, nth?: number, turn?: number, seat?: number,
 *   round?: '' | 'new' | 'last', rows?: number, step?: number, dur?: number, party?: boolean }} CueInfo
 */

/** @type {Kit} */
export const ARCADE_KIT = { lead: 'triangle', spark: 'square', low: 'triangle', key: 0, ring: 1, noise: 1 };

/** @param {Kit} k @param {number} midi */
const hz = (k, midi) => 440 * 2 ** ((midi + k.key - 69) / 12);

/** @param {Kit} k @param {number} midi @param {number} delay @param {number} dur @param {number} gain @returns {Note} */
const lead = (k, midi, delay, dur, gain) => ({ freq: hz(k, midi), delay, dur: dur * k.ring, gain: gain * (k.level ?? 1), type: k.lead });
/** @param {Kit} k @param {number} midi @param {number} delay @param {number} dur @param {number} gain @returns {Note} */
const spark = (k, midi, delay, dur, gain) => ({ freq: hz(k, midi), delay, dur: dur * k.ring, gain: gain * (k.level ?? 1), type: k.spark });
/** @param {Kit} k @param {number} freq @param {number} to @param {number} delay @param {number} dur @param {number} gain @returns {Note} */
const thump = (k, freq, to, delay, dur, gain) => ({ freq, to, delay, dur, gain, type: k.low });
/** @param {Kit} k @param {Omit<Note, 'kind'>} o @returns {Note} */
const noise = (k, o) => ({ kind: 'noise', filter: 'bandpass', ...o, gain: (o.gain ?? 0.2) * k.noise });

/** The dart going into the board: a short crack and the board's own thud. @param {Kit} k */
const thunk = (k) => [
  noise(k, { freq: 2400, to: 900, dur: 0.05, gain: 0.6, attack: 0.001 }),
  thump(k, 210, 62, 0, 0.14, 0.42),
];
/** @param {Kit} k @param {number} delay @param {number} gain @param {number} [dur] */
const crash = (k, delay, gain, dur = 0.7) => noise(k, { freq: 5200, filter: 'highpass', delay, dur, gain, attack: 0.003 });

/** a later dart of the turn sounds a little higher */
const STEP = [0, 2, 4];
/** each seat has its own call, so you can hear whose turn it is */
const SEAT = [0, 3, 5, 7, 10, 12];

/** @type {Record<string, (k: Kit, i: CueInfo) => Note[]>} */
export const CUES = {
  hit(k, { tier = 'single', nth = 0 }) {
    const up = STEP[nth] ?? 0;
    if (tier === 'double') {
      return [...thunk(k), spark(k, 79 + up, 0.05, 0.08, 0.09), spark(k, 86 + up, 0.12, 0.16, 0.09), lead(k, 67 + up, 0.05, 0.24, 0.1)];
    }
    if (tier === 'triple') {
      return [...thunk(k),
        ...[76, 79, 83, 88].map((n, i) => spark(k, n + up, 0.045 + i * 0.05, i === 3 ? 0.26 : 0.08, 0.09)),
        lead(k, 64 + up, 0.05, 0.36, 0.13), lead(k, 71 + up, 0.05, 0.36, 0.1),
        crash(k, 0.18, 0.09, 0.3)];
    }
    if (tier === 'bull' || tier === 'dbull') {
      const big = tier === 'dbull';
      return [...thunk(k),
        { freq: hz(k, 55), to: hz(k, 79), delay: 0.02, dur: 0.16, gain: 0.12, type: k.lead },
        ...[76, 83, 88].map((n) => lead(k, n, 0.16, 0.45, 0.1)),
        ...(big ? [thump(k, 120, 38, 0.16, 0.55, 0.45), crash(k, 0.16, 0.14, 0.8),
          ...[88, 91, 95, 100].map((n, i) => spark(k, n, 0.28 + i * 0.06, 0.12, 0.07))] : [])];
    }
    return [...thunk(k), lead(k, 72 + up, 0.03, 0.12, 0.09)];
  },
  miss: (k) => [
    noise(k, { freq: 1500, to: 260, dur: 0.22, gain: 0.3, attack: 0.04 }),
    { freq: 300, to: 105, delay: 0.08, dur: 0.3, gain: 0.2, type: k.low },
  ],
  undo: (k) => [{ freq: 620, to: 380, dur: 0.1, gain: 0.08, type: k.spark }],
  /** the turn is over; `turn` 0..4 says how good it was */
  turnEnd(k, { turn = 0 }) {
    if (turn === 0) return [lead(k, 76, 0.1, 0.12, 0.1)];
    const runs = [[], [72, 79], [72, 76, 79, 84], [72, 76, 79, 84, 88], [72, 76, 79, 84, 88, 91, 96]];
    const at = 0.22; // after the third dart has been heard
    const gap = turn >= 3 ? 0.065 : 0.08;
    const end = at + runs[turn].length * gap;
    return [
      ...runs[turn].map((n, i) => lead(k, n, at + i * gap, 0.16, 0.15)),
      ...(turn >= 2 ? [crash(k, end, 0.12 + turn * 0.02, 0.4 + turn * 0.2), ...[72, 79, 84].map((n) => lead(k, n, end, 0.5, 0.1))] : []),
      ...(turn >= 3 ? [thump(k, 110, 40, end, 0.5, 0.42)] : []),
      ...(turn === 4 ? [96, 91, 96, 100].map((n, i) => spark(k, n, end + 0.1 + i * 0.09, 0.14, 0.08)) : []),
    ];
  },
  /** the next player steps up; a new round adds a drum, the last round an alarm */
  change(k, { seat = 0, round = '' }) {
    const up = SEAT[seat % SEAT.length];
    return [
      noise(k, { freq: 420, to: 2600, dur: 0.2, gain: 0.16, attack: 0.09 }),
      lead(k, 67 + up, 0.12, 0.1, 0.14), lead(k, 74 + up, 0.22, 0.2, 0.14),
      ...(round ? [thump(k, 130, 48, 0.12, 0.3, 0.4)] : []),
      ...(round === 'last' ? [0.42, 0.62, 0.82].flatMap((t) => [spark(k, 63, t, 0.12, 0.08), thump(k, 130, 48, t, 0.18, 0.36)]) : []),
    ];
  },
  start: (k) => [
    ...[60, 67, 72, 76].map((n, i) => lead(k, n, i * 0.08, 0.14, 0.14)),
    spark(k, 84, 0.34, 0.3, 0.07), thump(k, 130, 48, 0.34, 0.32, 0.4), crash(k, 0.34, 0.1, 0.5),
  ],
  /** a rising run for bulls in a row */
  bullStreak: (k) => [84, 88, 91, 96].map((n, i) => lead(k, n, 0.25 + i * 0.09, 0.16, 0.13)),
  bust: (k) => [
    ...[58, 54, 49].map((n, i) => spark(k, n, i * 0.13, 0.16, 0.09)),
    thump(k, 150, 34, 0.36, 0.6, 0.45), noise(k, { freq: 300, to: 90, filter: 'lowpass', delay: 0.36, dur: 0.6, gain: 0.35, attack: 0.005 }),
  ],
  heartbeat: (k) => [thump({ ...k, low: 'sine' }, 72, 58, 0, 0.12, 0.5), thump({ ...k, low: 'sine' }, 62, 50, 0.17, 0.14, 0.5)],
  /** the game was just decided; the fanfare waits for the results */
  win: (k) => [...[72, 76, 79, 84].map((n, i) => lead(k, n, 0.12 + i * 0.09, 0.2, 0.16)), crash(k, 0.48, 0.14, 0.8), thump(k, 130, 40, 0.48, 0.5, 0.42)],
  /** the results coming in: a drum roll that swells, and a note for each row, higher every time */
  results(k, { rows = 0, step = 0.13, dur = 0.7 }) {
    const hits = Math.min(24, Math.max(4, Math.round(dur / 0.055)));
    return [
      ...Array.from({ length: hits }, (_, i) => noise(k, { freq: i % 2 ? 210 : 260, delay: (i * dur) / hits, dur: 0.06, gain: 0.12 + (0.34 * i) / hits, attack: 0.002 })),
      ...Array.from({ length: Math.min(rows, 12) }, (_, i) => spark(k, 64 + i * 2, i * step, 0.09, 0.07)),
    ];
  },
  /** the winner: a fanfare and a cheer, or a short one when you played alone */
  champion(k, { party = true }) {
    if (!party) return [crash(k, 0, 0.12, 0.7), thump(k, 130, 44, 0, 0.4, 0.4), ...[72, 76, 79, 84].map((n, i) => lead(k, n, i * 0.1, i === 3 ? 0.7 : 0.16, 0.15))];
    const horn = /** @type {[number, number, number][]} */ ([[67, 0, 0.1], [67, 0.13, 0.1], [67, 0.26, 0.1], [72, 0.39, 0.3], [70, 0.72, 0.12], [72, 0.86, 0.12], [79, 1, 0.9]]);
    return [
      crash(k, 0, 0.16, 0.9), thump(k, 130, 40, 0, 0.5, 0.45),
      ...horn.map(([n, at, dur]) => lead(k, n, at, dur, 0.17)),
      ...horn.filter(([, , dur]) => dur >= 0.3).flatMap(([n, at, dur]) => [lead(k, n - 5, at, dur, 0.09), lead(k, n - 12, at, dur, 0.11)]),
      crash(k, 1, 0.16, 1.2), thump(k, 130, 40, 1, 0.6, 0.45),
      ...[84, 88, 91, 96].map((n, i) => spark(k, n, 1.1 + i * 0.08, 0.16, 0.05)),
      noise(k, { freq: 1100, delay: 0.9, dur: 1.9, gain: 0.16, attack: 0.5 }), // the crowd
    ];
  },
};

/** The notes of a cue; an unknown id is silent. @param {string} id @param {Kit} kit @param {CueInfo} [info] @returns {Note[]} */
export const cue = (id, kit, info = {}) => (Object.hasOwn(CUES, id) ? CUES[id](kit, info) : []);
