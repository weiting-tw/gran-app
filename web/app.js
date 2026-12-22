import { createGameWithEffects, applyEvent, makeSegment, ranking, getGame, newSeed } from './engine.js';
import { saveGame, loadGame, clearGame } from './session.js';
import { bluetoothSupported, connectGranboard } from './board/granboard.js';
import { drawDartboard } from './board/dartboard.js';
import { createBoardTest } from './board/boardtest.js';
import { createBridgeClient } from './board/bridge-client.js';
import {
  CONNECTION_KEY, loadConnection, saveConnection, validBridgeUrl, mixedContentBlocked, isBoardSegment, defaultBridgeUrl,
} from './board/connection.js';
import { leaderboards } from './stats.js';
import { createMatchLog } from './match-log.js';
import { $, $$, escapeHtml } from './ui/dom.js';
import { gameSound } from './ui/sound.js';
import { band, champion, clearFx, floatScore, impact, playAnimations, pop, setMotion, slideIn, stamp, turnTotal } from './ui/fx.js';
import { dartTier, isLastRound, shownScore, turnGain, turnTier } from './ui/moments.js';
import { THEMES, savedTheme, saveTheme, themeById } from './ui/themes.js';
import {
  createQueue, isQueue, recordResult, addContender, removeContender, stageNames, crowned, standings, contender,
  MIN_PLAYERS, REST_STREAK,
} from './queue.js';

const store = window.localStorage;

const screens = ['menu', 'setup', 'queue', 'game', 'result', 'board', 'boardtest'];
function show(name) {
  clearFx();
  if ($('#screen-result').classList.contains('active')) gameSound().stop(); // no fanfare over the next game
  if (name !== 'game') stopAnnouncing();
  for (const s of screens) $('#screen-' + s).classList.toggle('active', s === name);
  if (name !== 'game') setMoreOpen(false);
  // the game screen has its own plain background (no dartboard art behind the on-screen board)
  document.body.classList.toggle('in-game', name === 'game');
  // every screen opens at its top, title in view
  $('#screen-' + name).scrollTop = 0;
  window.scrollTo({ top: 0 });
}

// ---------- small notice at the bottom (e.g. "game saved")
/** @type {any} */
let toastTimer = null;
/** @param {string} text */
function toast(text) {
  const el = $('#toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 3000);
}

// ---------- sound on / off (remembered)
function renderMute() {
  const muted = gameSound().muted;
  const btn = $('#mute');
  btn.textContent = muted ? '🔇' : '🔊';
  btn.setAttribute('aria-pressed', String(muted));
  btn.setAttribute('aria-label', muted ? '已靜音，點一下開啟音效' : '音效開著，點一下靜音');
}
$('#mute').addEventListener('click', () => { gameSound().setMuted(!gameSound().muted); renderMute(); });
renderMute();

// ---------- theme: colours (CSS), sounds and motion change together (web/ui/themes.js)
/** @param {import('./ui/themes.js').Theme} theme */
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme.id;
  $('meta[name="theme-color"]').content = theme.chrome;
  gameSound().setKit(theme.sound);
  setMotion(theme.motion);
  for (const b of $$('#theme-list button')) b.setAttribute('aria-pressed', String(b.dataset.theme === theme.id));
}
for (const theme of THEMES) {
  const b = document.createElement('button');
  b.className = 'theme-card';
  b.dataset.theme = theme.id;
  b.innerHTML = '<span class="theme-swatch" aria-hidden="true"><i></i><i></i><i></i></span>'
    + `<span class="theme-name">${escapeHtml(theme.name)}</span><span class="theme-note">${escapeHtml(theme.note)}</span>`;
  b.addEventListener('click', () => {
    applyTheme(themeById(theme.id));
    saveTheme(store, theme);
    gameSound().play('start'); // hear it as well as see it
  });
  $('#theme-list').appendChild(b);
}
$('#theme-open').hidden = THEMES.length < 2;
$('#theme-open').addEventListener('click', () => { $('#theme').hidden = false; });
$('#theme-close').addEventListener('click', () => { $('#theme').hidden = true; });
applyTheme(savedTheme(store));

/** MISS / UNDO live behind the "⋯" button on the game screen. @param {boolean} open */
function setMoreOpen(open) {
  const more = /** @type {HTMLElement | null} */ (document.querySelector('#more-actions'));
  const btn = document.querySelector('#btn-more');
  if (!more || !btn) return;
  more.hidden = !open;
  btn.setAttribute('aria-expanded', String(open));
  btn.textContent = open ? '✕' : '⋯';
  btn.setAttribute('aria-label', open ? '收合 MISS、UNDO' : '更多操作：MISS、UNDO');
}

// ---------- setup state
let selectedGame = 'countup';
let playerCount = 2;
let selectedRounds = 8;
let selectedStartScore = 501;
let selectedLegs = 1;
let selectedTeams = false; // Cricket 2v2, only offered with 4 players
/** @type {import('./engine/types.js').GameState | null} */
let state = null;
/** @type {any} */
let lastConfig = null;

function renderNameInputs() {
  const box = $('#name-inputs');
  const existing = [...box.querySelectorAll('input')].map((i) => i.value);
  box.innerHTML = '';
  for (let i = 0; i < playerCount; i++) {
    const input = document.createElement('input');
    input.placeholder = '玩家 ' + (i + 1) + ' 名字';
    input.value = existing[i] || 'P' + (i + 1);
    input.maxLength = 12;
    box.appendChild(input);
  }
}

// only the options shown for the selected game; everything else keeps the game's defaults
function setupOptions() {
  if (selectedGame === 'countup') return { rounds: selectedRounds };
  if (selectedGame === '501') return { startScore: selectedStartScore, doubleOut: $('#double-out').checked, legs: selectedLegs };
  if (selectedGame === 'cricket') return { teams: selectedTeams && playerCount === 4 };
  if (selectedGame === 'random3') return { lenient: $('#lenient').checked };
  if (selectedGame === 'targetrush') return { advanced: $('#advanced').checked };
  return {};
}

function syncSetup() {
  const def = getGame(selectedGame);
  $('#setup-title').textContent = selectedGame === '501'
    ? selectedStartScore + ' 倒扣賽'
    : `${def.name.en} ${def.name.zh}`;
  playerCount = Math.min(def.players.max, Math.max(def.players.min, playerCount));
  // option rows declare which games they belong to (data-games="countup 501"),
  // and the head count they need, if any (data-players="4")
  $$('#screen-setup [data-games]').forEach((row) => {
    row.hidden = !row.dataset.games.split(' ').includes(selectedGame)
      || (!!row.dataset.players && Number(row.dataset.players) !== playerCount);
  });
  $$('#player-count button').forEach((b) => {
    const n = Number(b.dataset.count);
    b.hidden = n > def.players.max || n < def.players.min;
    b.classList.toggle('sel', n === playerCount);
  });
  renderNameInputs();
}

$$('button.game-card[data-game]').forEach((card) => {
  card.addEventListener('click', () => {
    selectedGame = card.dataset.game;
    syncSetup();
    show('setup');
  });
});
$$('#player-count button').forEach((btn) => {
  btn.addEventListener('click', () => {
    playerCount = Number(btn.dataset.count);
    syncSetup();
  });
});
/** A row of buttons where one is chosen. @param {string} box @param {(btn: any) => void} onPick */
function choiceRow(box, onPick) {
  const buttons = $$(box + ' button');
  for (const btn of buttons) {
    btn.addEventListener('click', () => {
      buttons.forEach((b) => b.classList.toggle('sel', b === btn));
      onPick(btn);
    });
  }
}
choiceRow('#rounds', (btn) => { selectedRounds = Number(btn.dataset.rounds); });
choiceRow('#start-score', (btn) => { selectedStartScore = Number(btn.dataset.score); syncSetup(); });
choiceRow('#legs', (btn) => { selectedLegs = Number(btn.dataset.legs); });
choiceRow('#teams', (btn) => {
  selectedTeams = btn.dataset.teams === '1';
  $('#teams-note').hidden = !selectedTeams;
});
$('#setup-back').addEventListener('click', () => show('menu'));
$('#setup-start').addEventListener('click', () => {
  const names = [...$$('#name-inputs input')].map((i) => i.value.trim());
  lastConfig = {
    game: selectedGame,
    players: names,
    options: setupOptions(),
  };
  startGame(lastConfig);
});

function startGame(config) {
  paused = false;
  // fresh seed per game; replay (undo / resume) reuses the one stored in config
  /** @type {ReturnType<typeof createGameWithEffects>} */
  let started;
  try {
    started = createGameWithEffects({ ...config, options: { ...config.options, seed: newSeed() } });
  } catch (err) {
    announce(err instanceof Error ? err.message : String(err)); // e.g. too few players for this game
    return;
  }
  state = started.state;
  pendingChangeUntil = 0;
  saveGame(store, state);
  show('game');
  render();
  noteTurnStart(true);
  gameSound().play('start');
  callTurn(null, state);
  for (const fx of started.effects) if (fx.kind === 'announce') announce(fx.text); // Chaos's first card
}

function leaveGame() {
  const inQueue = isQueueMatch(state);
  state = null;
  clearTimeout(queueCountdown);
  clearTimeout(pickerTimer);
  $('#picker').hidden = true;
  clearTimeout(resultTimer);
  clearGame(store);
  updateFreeze();
  renderResumeBar();
  if (inQueue && queue) return openQueueScreen();
  show('menu');
}

// ---------- resume a game interrupted by reload / kiosk crash
function renderResumeBar() {
  const saved = loadGame(store);
  $('#resume-bar').hidden = !saved;
  if (saved) {
    const view = getGame(saved.state.config.game).view;
    const names = saved.state.players.map((p) => p.name).join('、');
    $('#resume-text').textContent = `${view.title(saved.state)} · ${view.roundLabel(saved.state)} · ${names}`;
  }
}
$('#resume-go').addEventListener('click', () => {
  const saved = loadGame(store);
  if (!saved) return renderResumeBar();
  state = saved.state;
  lastConfig = state.config;
  pendingChangeUntil = 0;
  show('game');
  render();
  noteTurnStart(true);
});
$('#resume-drop').addEventListener('click', () => { clearGame(store); renderResumeBar(); });
renderResumeBar();

// ---------- early change player needs a second press (防誤觸換人鍵)
const CHANGE_CONFIRM_MS = 3000;
const CHANGE_CONFIRM_MIN_MS = 400; // a double tap is one press, not a confirmation
let pendingChangeUntil = 0;
/** @type {any} */
let pendingChangeTimer = null;
function requestChangePlayer() {
  if (!state) return;
  const early = state.phase === 'aiming' && state.darts.length < 3;
  if (early && Date.now() <= pendingChangeUntil
    && Date.now() < pendingChangeUntil - CHANGE_CONFIRM_MS + CHANGE_CONFIRM_MIN_MS) return;
  if (early && Date.now() > pendingChangeUntil) {
    pendingChangeUntil = Date.now() + CHANGE_CONFIRM_MS;
    clearTimeout(pendingChangeTimer);
    pendingChangeTimer = setTimeout(render, CHANGE_CONFIRM_MS + 50);
    render();
    return;
  }
  dispatch({ kind: 'changePlayer' });
}

// ---------- the big moments: a dart lands, a turn ends, the next player steps up
/** what each player had when their turn began, so undo finds the right one again @type {Map<string, number | null>} */
const turnStarts = new Map();
const turnKey = (s) => `${s.g.leg ?? 1}:${s.round}:${s.current}`;
/** @param {boolean} [fresh] a game just started or came back from the menu */
function noteTurnStart(fresh = false) {
  if (fresh) turnStarts.clear();
  if (state && state.phase === 'aiming' && state.darts.length === 0) turnStarts.set(turnKey(state), shownScore(state));
}

/** @param {any} prev the state before; null when the game starts @param {any} now */
function newRound(prev, now) {
  const { view } = getGame(now.config.game);
  const label = view.roundLabel(now);
  if (prev && view.roundLabel(prev) === label) return { label, round: /** @type {const} */ ('') };
  return { label, round: isLastRound(label) && !!prev ? /** @type {const} */ ('last') : /** @type {const} */ ('new') };
}

/** The band that says whose turn it is; a new round is named too. @param {any} prev @param {any} now */
function callTurn(prev, now) {
  const p = now.players[now.current];
  const { label, round } = newRound(prev, now);
  const roundText = round === 'last' ? `${label} · 最後一回合` : round ? label : '';
  if (now.players.length === 1) {
    if (roundText) band(roundText, '', p.color, round === 'last');
  } else band(`${p.name} 上場`, roundText, p.color, round === 'last');
}

/** @param {any} dart @param {string | undefined} ring which single: inside or outside the triples @param {number} nth */
function showDart(dart, ring, nth) {
  const tier = dartTier(dart);
  const area = ['', ring ? `-${ring}` : '-outer'].map((end) => $(`#sim-board [data-key="${dart.section}-${dart.segType}${end}"]`)).find(Boolean) ?? null;
  impact({ svg: $('#sim-board svg'), area, chip: $('#darts').children[nth], tier, label: tier === 'dbull' ? 'D-BULL' : tier === 'bull' ? 'BULL' : dart.shortName });
}

// ---------- engine dispatch + effects
const TICK_SAVE_MS = 5000;
let lastSavedAt = 0;
/** @param {import('./engine/types.js').GameEvent} event @param {string} [ring] for a single: 'inner' | 'outer', when known */
function dispatch(event, ring) {
  if (!state) return;
  // the game is over: a stray dart or RESET on the result screen must not touch it
  if (state.phase === 'gameEnd' && event.kind !== 'undo') return;
  const prev = state;
  const result = applyEvent(state, event);
  state = result.state;
  if (state === prev) return; // ignored event: nothing to save or redraw
  if (event.kind !== 'tick') pendingChangeUntil = 0;
  // a countdown second is saved at most every few seconds (SD card wear on the Pi);
  // anything a player did is saved at once
  const now = Date.now();
  if (event.kind !== 'tick' || now - lastSavedAt >= TICK_SAVE_MS || state.phase !== prev.phase) {
    saveGame(store, state);
    lastSavedAt = now;
  }
  const turnOver = event.kind !== 'undo' && prev.phase !== 'turnEnd' && state.phase === 'turnEnd';
  const gain = turnOver ? turnGain(state, turnStarts.get(turnKey(state)) ?? null) : null;
  const turn = turnTier(gain ?? 0);
  const nth = prev.phase === 'aiming' ? prev.darts.length : 0;
  // each sound once: changing early counts several misses in one go
  for (const id of new Set(result.effects.flatMap((fx) => (fx.kind === 'sound' ? [fx.id] : [])))) {
    gameSound().play(id, { tier: event.kind === 'hit' ? dartTier(event.segment) : 'single', nth, turn });
  }
  for (const fx of result.effects) if (fx.kind === 'voice') gameSound().say(fx.text);
  const calls = result.effects.flatMap((fx) => (fx.kind === 'announce' ? [fx.text] : []));
  if (calls.length) announce(...calls);
  // a plain countdown second only changes the banner: skip rebuilding the
  // cards and tables (Pi 3B redraws once a second during Hot Potato)
  const onlyClock = event.kind === 'tick' && !calls.length
    && prev.phase === state.phase && prev.current === state.current;
  if (onlyClock) renderBanner(false);
  else render(event.kind === 'undo' ? 'still' : prev.phase === 'turnEnd' ? 'turn' : 'play');
  playAnimations(result.effects.flatMap((fx) => (fx.kind === 'animation' ? [fx] : [])), {
    card: (id) => /** @type {HTMLElement | null} */ ($('#players').children[state?.players.findIndex((p) => p.id === id) ?? -1] ?? null),
    over: state.phase === 'gameEnd',
  });
  if (event.kind === 'hit') showDart(event.segment, ring, nth);
  if (event.kind === 'miss') showDart({ section: 0, segType: 'miss', value: 0 }, undefined, nth);
  if (gain !== null) turnTotal($('#darts'), `本回合 ${getGame(state.config.game).view.countsDown ? '−' : '+'}${gain}`, turn);
  if (event.kind === 'changePlayer' && prev.phase === 'turnEnd' && state.phase === 'aiming') {
    gameSound().play('change', { seat: state.current, round: newRound(prev, state).round });
    callTurn(prev, state);
  }
  noteTurnStart();
  clearTimeout(resultTimer);
  // let the last calls be read before the results come up
  if (state.phase === 'gameEnd') resultTimer = setTimeout(renderResult, 900 + CALL_MS * Math.max(0, calls.length - 1));
}

/** @type {any} */
let resultTimer = null;
/** @type {any} */
let announceTimer = null;
const CALL_MS = 700; // several calls from one dart: how long each shows before the next
/** Big text over the scores; several texts take turns. A newer call replaces them. @param {...string} texts */
function announce(...texts) {
  const el = $('#announce');
  const [text, ...rest] = texts;
  el.textContent = text;
  el.classList.add('show');
  pop(el, 0.6);
  clearTimeout(announceTimer);
  announceTimer = setTimeout(() => (rest.length ? announce(...rest) : el.classList.remove('show')), rest.length ? CALL_MS : 2200);
}
function stopAnnouncing() {
  clearTimeout(announceTimer);
  $('#announce').classList.remove('show');
  $('#announce').textContent = '';
}

// ---------- rendering
// Nothing is rebuilt when it can be updated: an element that stays lets its CSS transition
// run, and only what really changed gets an effect.

/**
 * What led to this draw: 'play' a dart or a pick (changes get their effects), 'turn' the next
 * player stepped up (new targets slide in, scores don't float), 'still' anything else
 * (a new or resumed game, undo): just show it.
 * @typedef {'play' | 'turn' | 'still'} Motion
 */

/** Change an element's text; true when it was different. @param {Element} el @param {string} text */
function setText(el, text) {
  if (el.textContent === text) return false;
  el.textContent = text;
  return true;
}

const TARGET_MARKS = { '': '', next: '▶', hit: '✓', miss: '✗' };

/** This turn's targets as chips. @param {import('./engine/types.js').TargetChip[]} chips @param {boolean} moving */
function renderTargets(chips, moving) {
  const box = $('#banner-targets');
  const key = `${state?.round}:${state?.current}:${chips.map((c) => c.label).join()}`;
  const fresh = box.dataset.key !== key;
  if (fresh) {
    box.dataset.key = key;
    box.innerHTML = '<span class="tlabel">目標：</span>' + chips.map(() => '<span class="target"><span class="tmark"></span><span class="tname"></span></span>').join('');
  }
  chips.forEach((c, i) => {
    const el = box.children[i + 1];
    const changed = setText(el.children[0], TARGET_MARKS[c.mark]);
    setText(el.children[1], c.label);
    el.className = `target ${c.mark}`;
    if (!moving) return;
    if (fresh) slideIn(el, { delay: i * 80, x: 24, y: 0 });
    else if (changed && c.mark !== 'next') pop(el.children[0], 0.3);
  });
}

/** @param {boolean} moving whether a change slides in */
function renderBanner(moving) {
  if (!state) return;
  const view = getGame(state.config.game).view;
  const chips = view.targets?.(state);
  const text = chips ? '' : view.banner?.(state) ?? '';
  $('#banner').hidden = !chips && !text;
  $('#banner-targets').hidden = !chips;
  if (chips) renderTargets(chips, moving);
  if (setText($('#banner-text'), text) && text && moving) slideIn($('#banner-text'));
  $('#rule-card').hidden = !view.cardUp;
  $('#rule-card').classList.toggle('up', !!view.cardUp?.(state)); // turning over is a CSS transition
}

/** @param {Motion} [motion] */
function render(motion = 'still') {
  if (!state) return;
  const view = getGame(state.config.game).view;
  $('#screen-game').dataset.category = isQueueMatch(state) ? 'party' : getGame(state.config.game).category;
  const timed = !!getGame(state.config.game).onTick;
  $('#btn-pause').hidden = !timed;
  $('#btn-pause').textContent = paused ? '▶ 繼續' : '⏸ 暫停';
  $('#round-label').textContent = view.roundLabel(state) + (timed && paused ? '（暫停中）' : '');
  renderQueueStrip();
  renderBanner(motion !== 'still');

  renderPlayers(view, motion);

  const darts = $('#darts');
  while (darts.children.length < 3) darts.appendChild(document.createElement('div'));
  for (let i = 0; i < 3; i++) {
    const d = state.darts[i];
    darts.children[i].className = 'dart' + (d ? ` filled ${dartTier(d)}` : '');
    setText(darts.children[i], d ? d.shortName : '·');
  }

  const hint = $('#hint');
  const pendingChange = state.phase === 'aiming' && Date.now() <= pendingChangeUntil;
  if (pendingChange) {
    hint.textContent = `還有 ${3 - state.darts.length} 鏢沒投，再按一次換人確認（沒投的算 Miss）`;
  } else if (state.phase === 'turnEnd') {
    const lt = state.lastTurn;
    const custom = view.turnEndText ? view.turnEndText(state) : '';
    hint.textContent = custom ? `${custom} — 拔鏢後按換人（或鏢板 RESET 鍵）` : lt
      ? `${state.players.find((p) => p.id === lt.playerId)?.name ?? ''} 本回合 ${lt.bust ? 'BUST 作廢' : lt.total + ' 分'} — 拔鏢後按換人（或鏢板 RESET 鍵）`
      : '';
  } else if (state.phase === 'aiming' && view.hint) {
    hint.textContent = view.hint(state);
  } else {
    hint.textContent = '';
  }
  renderTable(view, motion);
  renderPicker(view);
  updateFreeze();
  $('#btn-change').textContent = state.phase === 'turnEnd' ? '下一位 ▶' : pendingChange ? '確認換人 ▶' : '換人 ▶';
}

// Player cards are built once per game and then only updated, so their CSS
// transitions (current-player zoom, balloon meter) actually animate.
/** @param {any} view @param {Motion} motion */
function renderPlayers(view, motion) {
  if (!state) return;
  const game = state;
  const box = $('#players');
  const key = state.players.map((p) => p.id).join(',') + (view.meter ? ':m' : '');
  if (box.dataset.key !== key) {
    box.dataset.key = key;
    box.innerHTML = '';
    for (const p of state.players) {
      const div = document.createElement('div');
      div.className = 'player';
      div.style.setProperty('--pc', p.color);
      div.innerHTML = '<div class="pname"><span class="pn"></span><span class="badge"></span></div>'
        + (view.meter ? '<div class="meter"><div class="meter-fill"></div></div>' : '')
        + '<div class="pscore"></div><div class="psub"></div>';
      box.appendChild(div);
    }
    motion = 'still'; // new cards: there is nothing to have changed from
  }
  game.players.forEach((p, i) => {
    const div = /** @type {HTMLElement} */ (box.children[i]);
    /** @param {string} sel @returns {HTMLElement} */
    const part = (sel) => /** @type {HTMLElement} */ (div.querySelector(sel));
    const isCurrent = i === game.current && game.phase !== 'gameEnd';
    const mood = view.mood && !p.benched ? view.mood(p, state) : '';
    div.className = 'player' + (isCurrent ? ' current' : '') + (p.eliminated || p.benched ? ' out' : '') + (mood ? ' ' + mood : '');
    part('.pn').textContent = p.name;
    const badge = view.badge ? view.badge(p, state) : '';
    if (setText(part('.badge'), badge) && badge && motion !== 'still') pop(part('.badge'), 0.2);
    const fill = div.querySelector('.meter-fill');
    if (fill instanceof HTMLElement) fill.style.transform = `scale(${Math.max(0.08, Math.min(1, view.meter(p, state))).toFixed(3)})`;
    const score = String(view.score(p, state));
    const before = part('.pscore').textContent;
    if (setText(part('.pscore'), score) && motion === 'play' && !game.bust) floatScore(div, Number(score) - Number(before) || 0, !!view.countsDown);
    part('.psub').textContent = p.benched ? '旁觀決勝回合' : view.sub(p, state, isCurrent);
  });
}

/** @param {any} view @param {Motion} motion */
function renderTable(view, motion) {
  const table = $('#game-table');
  if (!state) return;
  const data = view.table ? view.table(state) : null;
  table.hidden = !data;
  if (!data) return;
  const cur = data.current ?? state.current;
  // built once per game; after that only the cells that changed are touched
  const key = JSON.stringify([state.config.options.seed, data.columns, data.rows.map((r) => r.label)]);
  if (table.dataset.key !== key) {
    table.dataset.key = key;
    table.innerHTML = '<tr>' + data.columns.map((c) => `<th>${escapeHtml(c)}</th>`).join('') + '</tr>'
      + data.rows.map((r) => `<tr><th>${escapeHtml(r.label)}</th>${r.cells.map(() => '<td><span class="mark"></span></td>').join('')}</tr>`).join('');
    motion = 'still';
  }
  /** @param {HTMLTableRowElement} tr */
  const markCurrent = (tr) => [...tr.cells].forEach((cell, i) => cell.classList.toggle('cur', i > 0 && i - 1 === cur));
  markCurrent(table.rows[0]);
  data.rows.forEach((r, y) => {
    const tr = table.rows[y + 1];
    markCurrent(tr);
    tr.classList.toggle('closed', !!r.closed);
    r.cells.forEach((c, x) => {
      const mark = tr.cells[x + 1].firstElementChild;
      if (setText(mark, c) && c && motion === 'play') stamp(mark, c === 'Ⓧ');
    });
  });
}

// ---------- countdown games: one tick per second while playing
let paused = false;
setInterval(() => {
  if (!state || state.phase === 'gameEnd' || paused || frozen()) return;
  if (document.visibilityState !== 'visible' || !getGame(state.config.game).onTick) return;
  dispatch({ kind: 'tick', ms: 1000 });
}, 1000);
$('#btn-pause').addEventListener('click', () => { paused = !paused; render(); });

// ---------- touch picker for the selectTarget phase (e.g. balloon attack)
/** @type {any} */
let pickerTimer = null;
let pickerKey = '';
function renderPicker(view) {
  const picker = $('#picker');
  const active = state && state.phase === 'selectTarget' && view.selectTarget;
  if (!active) {
    picker.hidden = true;
    clearTimeout(pickerTimer);
    pickerKey = '';
    return;
  }
  if (!state) return;
  const st = view.selectTarget;
  const key = state.history.filter((e) => e.kind !== 'tick').length + ':' + state.current;
  if (key === pickerKey) return; // already showing this pick
  pickerKey = key;
  $('#picker-prompt').textContent = st.prompt(state);
  const box = $('#picker-options');
  box.innerHTML = '';
  for (const opt of st.options(state)) {
    const b = document.createElement('button');
    b.className = 'big-btn';
    b.textContent = opt.label;
    b.addEventListener('click', () => dispatch({ kind: 'selectTarget', playerId: opt.id }));
    box.appendChild(b);
  }
  picker.hidden = false;
  clearTimeout(pickerTimer);
  const autoPick = () => {
    if (frozen()) { pickerTimer = setTimeout(autoPick, 1000); return; } // wait for the board
    if (state && state.phase === 'selectTarget') dispatch({ kind: 'selectTarget', playerId: st.auto(state) });
  };
  pickerTimer = setTimeout(autoPick, st.timeoutMs ?? 10_000);
}

function renderResult() {
  // the 900ms delay can outlive the game (quit / undo before it fires)
  if (!state || state.phase !== 'gameEnd') return;
  const view = getGame(state.config.game).view;
  const queueResult = recordQueueResult();
  recordMatch();
  $('#result-title').textContent = `${view.title(state)} 結算`;
  $('#result-note').textContent = view.resultNote ? view.resultNote(state) : '';
  const list = $('#result-list');
  list.innerHTML = '';
  const game = state;
  const winners = ranking(game).filter((p) => game.winnerIds.includes(p.id));
  const team = game.config.options.teams === true && winners.length === 2;
  setChampion(game.players.length === 1 ? '本局完成' : team ? '冠軍隊伍' : winners.length > 1 ? '並列冠軍' : '冠軍', winners);
  ranking(game).forEach((p, i) => {
    const won = game.winnerIds.includes(p.id);
    const row = document.createElement('div');
    row.className = 'result-row' + (won ? ' first' : '');
    row.innerHTML = `<span class="rank">${won ? 1 : i + 1}</span>
      <span class="rname" style="color:${p.color}">${escapeHtml(p.name)}${won ? ' 👑' : ''}</span>
      <span class="rscore">${escapeHtml(view.resultScore(p, game))}</span>`;
    list.appendChild(row);
  });
  renderQueueNext(queueResult);
  show('result');
  playResult(game.players.length > 1);
}

/** Who won, big, beside the trophy. @param {string} label @param {{ name: string, color?: string }[]} winners */
function setChampion(label, winners) {
  $('#champion-text').hidden = winners.length === 0;
  $('#champion-label').textContent = label;
  $('#champion-name').textContent = winners.map((w) => w.name).join('＋');
  $('#champion-name').style.color = winners.length === 1 && winners[0].color ? winners[0].color : '';
}

/** The results come in from last place up over a drum roll, then the champion. The buttons work all along. @param {boolean} party */
function playResult(party) {
  const rows = [...$('#result-list').children];
  const step = Math.min(220, 900 / Math.max(1, rows.length));
  // from alternating sides, as far as the screen has room for; on a phone from below instead
  const x = Math.min(60, (window.innerWidth - $('#result-list').clientWidth) / 2 - 20);
  rows.forEach((row, i) => slideIn(row, { delay: (rows.length - 1 - i) * step, x: x < 20 ? 0 : i % 2 ? x : -x, y: x < 20 ? 28 : 0, duration: 320 }));
  const after = party ? Math.max(650, rows.length * step) : 150;
  if (party) gameSound().play('results', { rows: rows.length, step: step / 1000, dur: after / 1000 });
  gameSound().play('champion', { party }, after / 1000 + 0.3); // as the trophy lands
  slideIn($('#champion-label'), { delay: after, y: 0, duration: 300 });
  champion({ trophy: $('#champion .trophy-art'), name: $('#champion-name'), rays: $('#champion-rays'), first: rows[0] }, { delay: after, party });
}

// ---------- match history & leaderboards (local + SQLite on the bridge)
/** @type {ReturnType<typeof createBridgeClient> | null} */
let bridge = null;
/** @param {object} msg */
function sendToBridge(msg) {
  bridge?.send(msg);
}
const matchLog = createMatchLog(store, sendToBridge);

function recordMatch() {
  if (state) matchLog.record(state, Date.now());
}

function renderBoard() {
  const matchHistory = matchLog.records();
  const { wins, top } = leaderboards(matchHistory);
  const box = $('#board-content');
  box.innerHTML = '';
  const section = (title, rows) => {
    const div = document.createElement('div');
    div.className = 'board-section';
    div.innerHTML = `<h3 class="category-title">${escapeHtml(title)}</h3>` + (rows.length
      ? rows.map((r, i) => `<div class="result-row${i === 0 ? ' first' : ''}"><span class="rank">${i + 1}</span>`
        + `<span class="rname">${escapeHtml(r.name)}</span><span class="rscore">${escapeHtml(r.value)}</span></div>`).join('')
      : '<p class="subtitle">還沒有紀錄</p>');
    box.appendChild(div);
  };
  section('勝場王（多人局）', wins.map((w) => ({ name: w.name, value: `${w.wins} 勝 / ${w.games} 場` })));
  for (const t of top) {
    section(t.title, t.rows.map((r) => ({ name: r.name, value: String(r.score) })));
  }
  $('#board-trophy').hidden = matchHistory.length > 0;
  $('#board-empty').hidden = matchHistory.length > 0;
  box.hidden = matchHistory.length === 0;
  $('#board-sync').textContent = matchHistory.length
    ? `共 ${matchHistory.length} 場${matchHistory.some((r) => !r.synced) ? '，部分還沒存到鏢板主機' : ''}`
    : '';
}
$('#open-board').addEventListener('click', () => { renderBoard(); show('board'); sendToBridge({ type: 'history' }); });
$('#board-back').addEventListener('click', () => show('menu'));
$('#board-go').addEventListener('click', () => show('menu'));

// ---------- Queue King session (web/queue.js holds the rules)
const QUEUE_KEY = 'granboard.queue.v1';
const QUEUE_NEXT_SECONDS = 8;
/** @type {import('./queue.js').QueueState | null} */
let queue = null;
/** the running queue (only called where one is running) */
const Q = () => /** @type {import('./queue.js').QueueState} */ (queue);
/** @type {string[]} */
let queueDraft = []; // names registered before the session starts
let queueGame = 'countup';
/** @type {any} */
let queueCountdown = null;

function saveQueue() {
  try {
    if (queue) store.setItem(QUEUE_KEY, JSON.stringify(queue));
    else store.removeItem(QUEUE_KEY);
  } catch { /* storage unavailable */ }
}
try { queue = JSON.parse(store.getItem(QUEUE_KEY) || 'null'); } catch { queue = null; }
if (queue !== null && !isQueue(queue)) { queue = null; saveQueue(); } // corrupt save: start fresh

const isQueueMatch = (s) => !!(queue && s && s.config.options.queueMatch === Q().matchNo);

function startQueueMatch() {
  if (!queue) return;
  clearTimeout(queueCountdown);
  lastConfig = {
    game: Q().match.game,
    players: stageNames(Q()),
    options: { ...queue.match.options, queueMatch: Q().matchNo },
  };
  startGame(lastConfig);
}

/** Feed the finished bout into the queue once; returns the winner's name or null. */
/** @type {number | null} */
let queueRecordedSeed = null; // one queue result per game, even if the result screen is drawn twice
/** @type {string | null} */
let queueRecordedWinner = null;
function recordQueueResult() {
  if (!state || !isQueueMatch(state)) return null;
  const game = state;
  if (queueRecordedSeed === state.config.options.seed) return queueRecordedWinner;
  const winnerIdx = state.winnerIds.map((id) => game.players.findIndex((p) => p.id === id));
  queue = recordResult(Q(), winnerIdx);
  saveQueue();
  queueRecordedSeed = state.config.options.seed;
  queueRecordedWinner = contender(Q(), /** @type {string} */ (Q().lastWinner)).name;
  return queueRecordedWinner;
}

function renderQueueNext(winnerName) {
  const active = !!winnerName && !!queue;
  $('#queue-next').hidden = !active;
  $('#queue-next-go').hidden = !active;
  $('#queue-roster-btn').hidden = !active;
  $('#result-again').hidden = active;
  clearTimeout(queueCountdown);
  if (!active) return;
  const w = contender(Q(), /** @type {string} */ (Q().lastWinner));
  const rested = Q().restedChampion
    ? `${w.name} 連勝 ${REST_STREAK} 場進名人堂，下場休息！`
    : Q().streakReset ? `${w.name} 連勝 ${REST_STREAK} 場進名人堂！沒有人能接替，連勝重新計算`
    : `${w.name} 守住擂台（連勝 ${w.streak}）${w.streak >= 3 ? ' 👑' : ''}`;
  const [a, b] = stageNames(Q());
  $('#queue-next-text').textContent = `${rested} · 下一場：${a} vs ${b}`;
  let left = QUEUE_NEXT_SECONDS;
  const tick = () => {
    if (frozen()) { queueCountdown = setTimeout(tick, 1000); return; }
    $('#queue-next-count').textContent = `${left} 秒後自動開始（可按「下一場」跳過）`;
    if (left-- <= 0) return startQueueMatch();
    queueCountdown = setTimeout(tick, 1000);
  };
  tick();
}

function renderQueueStrip() {
  const strip = $('#queue-strip');
  if (!isQueueMatch(state)) { strip.hidden = true; return; }
  const holder = contender(Q(), Q().stage[0]);
  const line = Q().queue.map((id) => contender(Q(), id).name).join(' → ') || '（沒人排隊）';
  const text = `擂台第 ${Q().matchNo} 場 · ${crowned(Q()) ? '👑 ' : ''}${holder.name}`
    + `${holder.streak ? `（連勝 ${holder.streak}）` : ''} · 排隊：${line}`;
  strip.hidden = false;
  if (setText(strip, text)) slideIn(strip, { x: 40, y: 0 });
}

function openQueueScreen() {
  renderQueueScreen();
  show('queue');
}

function renderQueueScreen() {
  const inSession = !!queue;
  $('#queue-setup').hidden = inSession;
  $('#queue-end').hidden = !inSession;
  $('#queue-start').textContent = inSession ? `開始第 ${Q().matchNo} 場` : '開始擂台';
  const roster = $('#queue-roster');
  roster.innerHTML = '';
  /** @type {{ id: string, name: string, tag: string }[]} */
  let rows;
  if (inSession) {
    const [h, c] = Q().stage;
    const holder = contender(Q(), h);
    rows = [
      { id: h, name: holder.name, tag: `擂主${holder.streak ? '・連勝 ' + holder.streak : ''}${crowned(Q()) ? ' 👑' : ''}` },
      { id: c, name: contender(Q(), c).name, tag: '挑戰者' },
      ...Q().queue.map((id, i) => ({ id, name: contender(Q(), id).name, tag: `排隊 ${i + 1}` })),
    ];
    const fame = Q().hallOfFame.map((f) => `${f.name}（${f.streak} 連勝）`).join('、');
    $('#queue-stage').textContent = fame ? `名人堂：${fame}` : '';
  } else {
    rows = queueDraft.map((name, i) => ({ id: String(i), name, tag: i < 2 ? '先上場' : `排隊 ${i - 1}` }));
    $('#queue-stage').textContent = '';
  }
  for (const r of rows) {
    const div = document.createElement('div');
    div.className = 'queue-row';
    div.innerHTML = `<span class="qtag">${escapeHtml(r.tag)}</span><span class="qname">${escapeHtml(r.name)}</span>`;
    const del = document.createElement('button');
    del.className = 'small-btn';
    del.textContent = '移除';
    del.addEventListener('click', () => {
      if (inSession) { queue = removeContender(Q(), r.id); saveQueue(); } else queueDraft.splice(Number(r.id), 1);
      renderQueueScreen();
    });
    div.appendChild(del);
    roster.appendChild(div);
  }
  const count = inSession ? Q().roster.length : queueDraft.length;
  $('#queue-start').disabled = count < MIN_PLAYERS;
}

$('#open-queue').addEventListener('click', openQueueScreen);
choiceRow('#queue-game', (btn) => { queueGame = btn.dataset.game; });
/** the bout every pair plays (GDD-5: a short game) @type {Record<string, { game: string, options: Record<string, any> }>} */
const QUEUE_MATCHES = {
  countup: { game: 'countup', options: { rounds: 4 } },
  501: { game: '501', options: { startScore: 301 } },
  balloon: { game: 'balloon', options: {} },
};
function addQueueName() {
  const name = $('#queue-name').value.trim();
  if (!name) return;
  if (queue) { queue = addContender(Q(), name); saveQueue(); } else queueDraft.push(name);
  $('#queue-name').value = '';
  renderQueueScreen();
}
$('#queue-add').addEventListener('click', addQueueName);
$('#queue-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') addQueueName(); });
$('#queue-back').addEventListener('click', () => show('menu'));
$('#queue-start').addEventListener('click', () => {
  if (!queue) {
    queue = createQueue(queueDraft, QUEUE_MATCHES[queueGame]);
    queueDraft = [];
    saveQueue();
  }
  startQueueMatch();
});
$('#queue-next-go').addEventListener('click', startQueueMatch);
$('#queue-roster-btn').addEventListener('click', () => { clearTimeout(queueCountdown); openQueueScreen(); });
$('#queue-end').addEventListener('click', () => {
  if (!queue) return;
  const final = standings(Q());
  const fame = Q().hallOfFame.map((f) => `${f.name}（${f.streak} 連勝）`).join('、');
  queue = null;
  saveQueue();
  $('#result-title').textContent = '👑 擂台總結';
  $('#result-note').textContent = fame ? `名人堂：${fame}` : '';
  const list = $('#result-list');
  list.innerHTML = '';
  final.forEach((c, i) => {
    const row = document.createElement('div');
    row.className = 'result-row' + (i === 0 ? ' first' : '');
    row.innerHTML = `<span class="rank">${i + 1}</span><span class="rname">${escapeHtml(c.name)}</span>`
      + `<span class="rscore">${c.wins} 勝 · 最長連勝 ${c.bestStreak}</span>`;
    list.appendChild(row);
  });
  renderQueueNext(null);
  $('#result-again').hidden = true;
  setChampion('擂台王', final.slice(0, 1));
  show('result');
  playResult(true);
});

$('#btn-more').addEventListener('click', () => setMoreOpen($('#more-actions').hidden));
$('#btn-miss').addEventListener('click', () => dispatch({ kind: 'miss' }));
$('#btn-undo').addEventListener('click', () => dispatch({ kind: 'undo' }));
$('#btn-change').addEventListener('click', requestChangePlayer);
// 結束 keeps the game saved (only a finished game is cleared), and says so
function quitGame() {
  if (!state || state.phase === 'gameEnd' || isQueueMatch(state)) return leaveGame();
  state = null;
  clearTimeout(pickerTimer);
  $('#picker').hidden = true;
  clearTimeout(resultTimer);
  updateFreeze();
  renderResumeBar();
  show('menu');
  toast('本局已自動暫存，可以在主選單按「繼續上一局」接著玩');
}
$('#game-quit').addEventListener('click', quitGame);
$('#result-menu').addEventListener('click', leaveGame);
$('#result-again').addEventListener('click', () => startGame(lastConfig));

// ---------- simulated dartboard (clickable SVG)
$('#sim-board').appendChild(drawDartboard((section, segType, ring) => dispatch({ kind: 'hit', segment: makeSegment(section, segType) }, ring)));

// the on-screen board hides itself once a real board is connected (it would take
// half the screen), unless someone switched it on or off by hand
let simOn = true;
let simChosen = false;
function setSim(on) {
  simOn = on;
  document.body.classList.toggle('sim-off', !simOn);
  $('#sim-show').checked = simOn;
}
$('#sim-show').addEventListener('change', () => { simChosen = true; setSim($('#sim-show').checked); });

// ---------- board disconnect: freeze the game, scores are already saved
let boardConnected = false;
let boardEverConnected = false;
let bridgeDown = false; // the Pi bridge itself is gone (not just the board)
let freezeDismissed = false;
/** Re-checked on every render too, so a game started or resumed while disconnected freezes. */
function updateFreeze() {
  // only freeze a game that was being played on a real board
  const lost = boardEverConnected && !boardConnected;
  const visible = lost && !freezeDismissed && !!state && state.phase !== 'gameEnd'
    && $('#screen-game').classList.contains('active');
  $('#freeze').hidden = !visible;
  $('#freeze-title').textContent = bridgeDown ? '橋接程式斷線' : '鏢板斷線';
  if (!lost) freezeDismissed = false;
}
/** The game waits (no countdown, no auto picks) while the freeze screen is up. */
const frozen = () => !$('#freeze').hidden;
function setBoardConnected(connected) {
  if (connected && !boardConnected && !simChosen) setSim(false);
  boardConnected = connected;
  if (connected) { boardEverConnected = true; bridgeDown = false; }
  updateFreeze();
}
$('#freeze-continue').addEventListener('click', () => { freezeDismissed = true; updateFreeze(); });

// ---------- board connection: Pi bridge, Bluetooth straight from the browser, or sim only
const hadSavedConnection = (() => { try { return store.getItem(CONNECTION_KEY) !== null; } catch { return false; } })();
let connection = loadConnection(store, location, bluetoothSupported());
/** @type {{ name: string, disconnect: () => void } | null} */
let btBoard = null;

/** Full status in the settings panel; the header only shows a dot and a word or two. */
function setStatus(text, on) {
  const el = $('#board-status');
  el.textContent = text;
  // the practice board is a choice, not a problem: grey, not red
  const look = on ? 'on' : connection.mode === 'sim' ? 'sim' : 'off';
  el.className = 'status ' + look;
  $('#board-dot').className = 'dot ' + look;
  $('#board-short').textContent = on ? '已連線' : connection.mode === 'sim' ? '模擬' : '未連線';
  $('#conn-open').title = text;
}

function onBoardConnection(connected, label) {
  setStatus(connected ? label : '鏢板未連線', connected);
  setBoardConnected(connected);
  renderConnPanel();
}

// ---------- board test screen: show what every signal is read as, score nothing
const boardTest = createBoardTest({
  board: $('#bt-board'), last: $('#bt-last'), raw: $('#bt-raw'), progress: $('#bt-progress'), log: $('#bt-log'),
});
const testing = () => $('#screen-boardtest').classList.contains('active');
$('#conn-test').addEventListener('click', () => {
  $('#conn').hidden = true;
  boardTest.reset();
  show('boardtest');
});
$('#bt-clear').addEventListener('click', () => boardTest.reset());
$('#bt-exit').addEventListener('click', () => { renderResumeBar(); show('menu'); });
$('#bt-copy').addEventListener('click', async () => {
  const btn = $('#bt-copy');
  try {
    await navigator.clipboard.writeText(boardTest.logText());
    btn.textContent = '已複製';
  } catch {
    btn.textContent = '無法複製，請長按紀錄選取';
  }
  setTimeout(() => { btn.textContent = '複製紀錄'; }, 2000);
});

function onBoardHit(section, segType, ring) {
  if (!isBoardSegment(section, segType)) return; // never trust the wire blindly
  dispatch({ kind: 'hit', segment: makeSegment(section, segType) }, ring === 'inner' ? 'inner' : 'outer');
}

/** A message from the Pi bridge: board state, darts, RESET, or match history. */
function onBridgeMessage(ev) {
  if (matchLog.onBridgeMessage(ev) && $('#screen-board').classList.contains('active')) renderBoard();
  if (ev.type === 'board') onBoardConnection(!!ev.connected, '鏢板已連線（Pi 橋接）');
  else if (testing() && (ev.type === 'hit' || ev.type === 'unknown' || ev.type === 'changePlayer')) {
    const raw = typeof ev.raw === 'string' ? ev.raw.slice(0, 40) : ev.type === 'changePlayer' ? '66-84-78-64' : '';
    boardTest.signal(raw, ev.type === 'hit' ? ev : null);
  } else if (ev.type === 'hit') onBoardHit(ev.section, ev.segType);
  else if (ev.type === 'changePlayer') requestChangePlayer();
}

/** @param {string} url */
function connectBridge(url) {
  bridge = createBridgeClient({
    url,
    onOpen: () => {
      bridgeDown = false;
      if (!boardConnected) setStatus('橋接已連線，等待鏢板…', false);
      matchLog.sync();
    },
    onMessage: onBridgeMessage,
    onClose: () => {
      setStatus('橋接未連線（模擬鏢盤可用）', false);
      bridgeDown = true;
      setBoardConnected(false);
    },
  });
}

function stopSources() {
  bridgeDown = false;
  boardConnected = false;
  if (bridge) { const b = bridge; bridge = null; b.close(); }
  if (btBoard) { const b = btBoard; btBoard = null; b.disconnect(); }
}

function startConnection() {
  stopSources();
  const { mode, bridgeUrl } = connection;
  if (mode === 'bridge') {
    if (mixedContentBlocked(location.protocol, bridgeUrl)) {
      setStatus('橋接位址被瀏覽器擋下', false);
    } else {
      setStatus('連線橋接中…', false);
      connectBridge(bridgeUrl);
    }
  } else if (mode === 'bluetooth') {
    setStatus('藍牙未連線', false); // why Bluetooth can't be used here is the hint's job, said once
  } else {
    setStatus('模擬模式', false);
  }
  renderConnPanel();
}

async function connectBluetooth() {
  if (!bluetoothSupported()) return;
  stopSources();
  setStatus('藍牙連線中…', false);
  setConnHint('請在瀏覽器跳出的清單選你的 GranBoard。');
  try {
    btBoard = await connectGranboard({
      onSignal: (raw) => { if (testing()) boardTest.signal(raw); },
      onEvent: (ev) => {
        if (testing()) return;
        if (ev.kind === 'reset') requestChangePlayer();
        else onBoardHit(ev.section, ev.segType, ev.ring);
      },
      onConnection: (c) => onBoardConnection(c, `鏢板已連線（藍牙：${btBoard ? btBoard.name : 'GranBoard'}）`),
    });
    onBoardConnection(true, `鏢板已連線（藍牙：${btBoard.name}）`);
  } catch (e) {
    btBoard = null;
    const err = /** @type {any} */ (e);
    const cancelled = err && err.name === 'NotFoundError';
    setStatus(cancelled ? '藍牙未連線' : '藍牙連線失敗', false);
    setConnHint(cancelled
      ? '沒有選到鏢板。確認鏢板已開機、沒被其他手機或 App 連著，再按一次。'
      : `連線失敗：${err && err.message ? err.message : err}`);
  }
}

/**
 * Text with `backtick` parts: an address becomes <code> on one line, a command (has spaces)
 * becomes <code> that wraps only between words, any other part (a key word such as 藍牙直連)
 * just never breaks in the middle.
 * @param {HTMLElement} el @param {string} text
 */
function setRichText(el, text) {
  el.textContent = '';
  text.split('`').forEach((part, i) => {
    if (!part) return;
    if (i % 2 === 0) { el.appendChild(document.createTextNode(part)); return; }
    const isCode = part.includes('://') || part.includes(' ') || part.includes('.');
    const node = document.createElement(isCode ? 'code' : 'span');
    node.textContent = part;
    if (!isCode) node.className = 'nw';
    else if (part.includes(' ')) node.className = 'cmd';
    el.appendChild(node);
  });
}
/** @param {string} text */
const setConnHint = (text) => setRichText($('#conn-hint'), text);

function renderConnPanel() {
  const { mode, bridgeUrl } = connection;
  for (const b of $$('#conn-modes button')) {
    b.classList.toggle('selected', b.dataset.mode === mode);
  }
  $('#conn-bt').hidden = mode !== 'bluetooth';
  $('#conn-bridge').hidden = mode !== 'bridge';
  if (document.activeElement !== $('#conn-url')) $('#conn-url').value = bridgeUrl;
  // the box starts with the same address this note names
  setRichText($('#conn-bridge-note'), `Pi 上橋接程式的位址。預設是 \`${defaultBridgeUrl(location)}\`，在 Pi 本機的 kiosk 開時就是 \`ws://localhost:8765\`。`);
  $('#conn-bt-connect').disabled = !bluetoothSupported();
  $('#conn-bt-connect').textContent = btBoard ? `重新選擇鏢板（目前：${btBoard.name}）` : '連線鏢板';
  let hint = '';
  if (mode === 'bluetooth' && !bluetoothSupported()) {
    hint = window.isSecureContext
      ? '這個瀏覽器不能用`藍牙直連`，請用電腦或 Android 的 Chrome／Edge（iPhone、iPad 不支援）。'
      : '`藍牙直連`只能在 https 或 localhost 網址使用。';
  } else if (mode === 'bridge' && mixedContentBlocked(location.protocol, bridgeUrl)) {
    hint = 'https 網頁不能連 `ws://` 的橋接。請改用`藍牙直連`，或在 Pi 上開 `http://localhost:8000`。';
  } else if (mode === 'bridge' && !/^wss?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(bridgeUrl)) {
    hint = `從別台裝置連 Pi 橋接時，Pi 上要這樣啟動：\`bridge.py --host 0.0.0.0 --allow-origin\` \`${location.origin}\``;
  } else if (mode === 'sim') {
    hint = '只用畫面上的模擬鏢盤，不連實體鏢板。';
  }
  if (hint || !$('#conn-hint').textContent) setConnHint(hint);
}

function openConnPanel() { setConnHint(''); renderConnPanel(); $('#conn').hidden = false; }
$('#conn-open').addEventListener('click', openConnPanel);
$('#conn-close').addEventListener('click', () => { $('#conn').hidden = true; });
for (const b of $$('#conn-modes button')) {
  b.addEventListener('click', () => {
    connection = { ...connection, mode: /** @type {any} */ (b.dataset.mode) };
    saveConnection(store, connection);
    setConnHint('');
    startConnection();
  });
}
$('#conn-bt-connect').addEventListener('click', connectBluetooth);
$('#conn-url-save').addEventListener('click', () => {
  const url = $('#conn-url').value.trim();
  if (!validBridgeUrl(url)) { setConnHint('位址格式要像 `ws://192.168.1.20:8765`'); return; }
  connection = { mode: 'bridge', bridgeUrl: url };
  saveConnection(store, connection);
  setConnHint('');
  startConnection();
});

startConnection();
// first visit away from the Pi kiosk: show how to connect instead of a silent red pill
if (!hadSavedConnection && connection.mode !== 'bridge') openConnPanel();
