import { createGame, applyEvent, makeSegment, ranking, getGame, newSeed } from './engine.js';
import { saveGame, loadGame, clearGame } from './session.js';

const store = window.localStorage;

const $ = (s) => document.querySelector(s);
const screens = ['menu', 'setup', 'game', 'result'];
function show(name) {
  for (const s of screens) $('#screen-' + s).classList.toggle('active', s === name);
}

// ---------- sound (WebAudio beeps, no assets needed)
let audio = null;
function beep(freq, dur = 0.12, delay = 0) {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    const t = audio.currentTime + delay;
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = freq; o.type = 'square';
    g.gain.setValueAtTime(0.08, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + dur);
  } catch (_) { /* audio unavailable */ }
}
const SOUNDS = {
  hit: () => beep(880), miss: () => beep(220, 0.2), bust: () => { beep(160, 0.3); beep(120, 0.4, 0.15); },
  turnEnd: () => beep(660), undo: () => beep(440),
  win: () => [523, 659, 784, 1046].forEach((f, i) => beep(f, 0.18, i * 0.14)),
};

// ---------- setup state
let selectedGame = 'countup';
let playerCount = 2;
let selectedRounds = 8;
let selectedStartScore = 501;
let state = null;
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

function syncSetup() {
  const def = getGame(selectedGame);
  $('#setup-title').textContent = selectedGame === '501'
    ? selectedStartScore + ' 倒扣賽'
    : `${def.name.en} ${def.name.zh}`;
  // option rows declare which games they belong to: data-games="countup 501"
  document.querySelectorAll('#screen-setup [data-games]').forEach((row) => {
    row.hidden = !row.dataset.games.split(' ').includes(selectedGame);
  });
  playerCount = Math.min(def.players.max, Math.max(def.players.min, playerCount));
  document.querySelectorAll('#player-count button').forEach((b) => {
    const n = Number(b.dataset.count);
    b.hidden = n > def.players.max || n < def.players.min;
    b.classList.toggle('sel', n === playerCount);
  });
  renderNameInputs();
}

document.querySelectorAll('button.game-card').forEach((card) => {
  card.addEventListener('click', () => {
    selectedGame = card.dataset.game;
    syncSetup();
    show('setup');
  });
});
document.querySelectorAll('#player-count button').forEach((btn) => {
  btn.addEventListener('click', () => {
    playerCount = Number(btn.dataset.count);
    syncSetup();
  });
});
document.querySelectorAll('#rounds button').forEach((btn) => {
  btn.addEventListener('click', () => {
    selectedRounds = Number(btn.dataset.rounds);
    document.querySelectorAll('#rounds button').forEach((b) => b.classList.toggle('sel', b === btn));
  });
});
document.querySelectorAll('#start-score button').forEach((btn) => {
  btn.addEventListener('click', () => {
    selectedStartScore = Number(btn.dataset.score);
    document.querySelectorAll('#start-score button').forEach((b) => b.classList.toggle('sel', b === btn));
    syncSetup();
  });
});
$('#setup-back').addEventListener('click', () => show('menu'));
$('#setup-start').addEventListener('click', () => {
  const names = [...document.querySelectorAll('#name-inputs input')].map((i) => i.value.trim());
  lastConfig = {
    game: selectedGame,
    players: names,
    options: {
      doubleOut: $('#double-out').checked,
      rounds: selectedRounds,
      startScore: selectedStartScore,
    },
  };
  startGame(lastConfig);
});

function startGame(config) {
  // fresh seed per game; replay (undo / resume) reuses the one stored in config
  state = createGame({ ...config, options: { ...config.options, seed: newSeed() } });
  pendingChangeUntil = 0;
  saveGame(store, state);
  show('game');
  render();
}

function leaveGame() {
  state = null;
  clearTimeout(pickerTimer);
  $('#picker').hidden = true;
  clearTimeout(resultTimer);
  clearGame(store);
  setFrozen(false);
  renderResumeBar();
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
});
$('#resume-drop').addEventListener('click', () => { clearGame(store); renderResumeBar(); });
renderResumeBar();

// ---------- early change player needs a second press (防誤觸換人鍵)
const CHANGE_CONFIRM_MS = 3000;
let pendingChangeUntil = 0;
let pendingChangeTimer = null;
function requestChangePlayer() {
  if (!state) return;
  const early = state.phase === 'aiming' && state.darts.length < 3;
  if (early && Date.now() > pendingChangeUntil) {
    pendingChangeUntil = Date.now() + CHANGE_CONFIRM_MS;
    clearTimeout(pendingChangeTimer);
    pendingChangeTimer = setTimeout(render, CHANGE_CONFIRM_MS + 50);
    render();
    return;
  }
  dispatch({ kind: 'changePlayer' });
}

// ---------- engine dispatch + effects
function dispatch(event) {
  if (!state) return;
  const result = applyEvent(state, event);
  state = result.state;
  pendingChangeUntil = 0;
  saveGame(store, state);
  for (const fx of result.effects) {
    if (fx.kind === 'sound' && SOUNDS[fx.id]) SOUNDS[fx.id]();
    if (fx.kind === 'announce') announce(fx.text);
  }
  render();
  clearTimeout(resultTimer);
  if (state.phase === 'gameEnd') resultTimer = setTimeout(renderResult, 900);
}

let resultTimer = null;
let announceTimer = null;
function announce(text) {
  const el = $('#announce');
  el.textContent = text;
  el.classList.remove('show');
  void el.offsetWidth; // restart animation
  el.classList.add('show');
  clearTimeout(announceTimer);
  announceTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

// ---------- rendering
function render() {
  if (!state) return;
  const view = getGame(state.config.game).view;
  $('#round-label').textContent = view.roundLabel(state);
  const banner = view.banner ? view.banner(state) : '';
  $('#banner').textContent = banner;
  $('#banner').hidden = !banner;

  const box = $('#players');
  box.innerHTML = '';
  state.players.forEach((p, i) => {
    const isCurrent = i === state.current && state.phase !== 'gameEnd';
    const div = document.createElement('div');
    div.className = 'player' + (isCurrent ? ' current' : '') + (p.eliminated ? ' out' : '');
    div.style.setProperty('--pc', p.color);
    const meter = view.meter
      ? `<div class="meter"><div class="meter-fill" style="transform:scale(${Math.max(0.08, Math.min(1, view.meter(p, state))).toFixed(3)})"></div></div>`
      : '';
    const badge = view.badge ? view.badge(p, state) : '';
    div.innerHTML = `<div class="pname">${escapeHtml(p.name)}${badge ? ' <span class="badge">' + escapeHtml(badge) + '</span>' : ''}</div>
      ${meter}
      <div class="pscore">${escapeHtml(String(view.score(p, state)))}</div>
      <div class="psub">${escapeHtml(view.sub(p, state, isCurrent))}</div>`;
    box.appendChild(div);
  });

  const darts = $('#darts');
  darts.innerHTML = '';
  for (let i = 0; i < 3; i++) {
    const d = state.darts[i];
    const div = document.createElement('div');
    div.className = 'dart' + (d ? ' filled' + (d.value === 0 ? ' miss' : '') : '');
    div.textContent = d ? d.shortName : '·';
    darts.appendChild(div);
  }

  const hint = $('#hint');
  const pendingChange = state.phase === 'aiming' && Date.now() <= pendingChangeUntil;
  if (pendingChange) {
    hint.textContent = `還有 ${3 - state.darts.length} 鏢沒投，再按一次換人確認（沒投的算 Miss）`;
  } else if (state.phase === 'turnEnd') {
    const lt = state.lastTurn;
    hint.textContent = lt
      ? `${state.players.find((p) => p.id === lt.playerId).name} 本回合 ${lt.bust ? 'BUST 作廢' : lt.total + ' 分'} — 拔鏢後按換人（或鏢板 RESET 鍵）`
      : '';
  } else if (state.phase === 'aiming' && view.hint) {
    hint.textContent = view.hint(state);
  } else {
    hint.textContent = '';
  }
  renderPicker(view);
  $('#btn-change').textContent = state.phase === 'turnEnd' ? '下一位 ▶' : pendingChange ? '確認換人 ▶' : '換人 ▶';
}

// ---------- touch picker for the selectTarget phase (e.g. balloon attack)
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
  const st = view.selectTarget;
  const key = state.history.length + ':' + state.current;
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
  pickerTimer = setTimeout(() => {
    if (state && state.phase === 'selectTarget') dispatch({ kind: 'selectTarget', playerId: st.auto(state) });
  }, st.timeoutMs ?? 10_000);
}

function renderResult() {
  // the 900ms delay can outlive the game (quit / undo before it fires)
  if (!state || state.phase !== 'gameEnd') return;
  const view = getGame(state.config.game).view;
  $('#result-title').textContent = `🏆 ${view.title(state)} 結算`;
  $('#result-note').textContent = view.resultNote ? view.resultNote(state) : '';
  const list = $('#result-list');
  list.innerHTML = '';
  ranking(state).forEach((p, i) => {
    const won = state.winnerIds.includes(p.id);
    const row = document.createElement('div');
    row.className = 'result-row' + (won ? ' first' : '');
    row.innerHTML = `<span class="rank">${i + 1}</span>
      <span class="rname" style="color:${p.color}">${escapeHtml(p.name)}${won ? ' 👑' : ''}</span>
      <span class="rscore">${escapeHtml(view.resultScore(p, state))}</span>`;
    list.appendChild(row);
  });
  show('result');
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

$('#btn-miss').addEventListener('click', () => dispatch({ kind: 'miss' }));
$('#btn-undo').addEventListener('click', () => dispatch({ kind: 'undo' }));
$('#btn-change').addEventListener('click', requestChangePlayer);
$('#game-quit').addEventListener('click', leaveGame);
$('#result-menu').addEventListener('click', leaveGame);
$('#result-again').addEventListener('click', () => startGame(lastConfig));

// ---------- simulated dartboard (clickable SVG)
const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
function wedge(cx, cy, r0, r1, a0, a1) {
  const p = (r, a) => [cx + r * Math.sin(a), cy - r * Math.cos(a)];
  const [x0, y0] = p(r1, a0), [x1, y1] = p(r1, a1), [x2, y2] = p(r0, a1), [x3, y3] = p(r0, a0);
  return `M${x0},${y0} A${r1},${r1} 0 0 1 ${x1},${y1} L${x2},${y2} A${r0},${r0} 0 0 0 ${x3},${y3} Z`;
}
function buildSimBoard() {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 200 200');
  const rings = [ // [r0, r1, segType]
    [88, 98, 'double'], [58, 88, 'single'], [48, 58, 'triple'], [18, 48, 'single'],
  ];
  ORDER.forEach((num, i) => {
    const a0 = (i - 0.5) * Math.PI / 10, a1 = (i + 0.5) * Math.PI / 10;
    for (const [r0, r1, segType] of rings) {
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', wedge(100, 100, r0, r1, a0, a1));
      const colored = segType !== 'single';
      path.setAttribute('fill', colored ? (i % 2 ? '#2e7d32' : '#c62828') : (i % 2 ? '#e8dcc0' : '#222'));
      path.addEventListener('click', () => dispatch({ kind: 'hit', segment: makeSegment(num, segType) }));
      svg.appendChild(path);
    }
    const label = document.createElementNS(NS, 'text');
    const a = i * Math.PI / 10;
    label.setAttribute('x', 100 + 93 * Math.sin(a));
    label.setAttribute('y', 100 - 93 * Math.cos(a) + 4);
    label.setAttribute('text-anchor', 'middle');
    label.textContent = num;
    svg.appendChild(label);
  });
  for (const [r, segType, fill] of [[18, 'single', '#2e7d32'], [9, 'double', '#c62828']]) {
    const c = document.createElementNS(NS, 'circle');
    c.setAttribute('cx', 100); c.setAttribute('cy', 100); c.setAttribute('r', r);
    c.setAttribute('fill', fill);
    c.addEventListener('click', () => dispatch({ kind: 'hit', segment: makeSegment(25, segType) }));
    svg.appendChild(c);
  }
  $('#sim-board').appendChild(svg);
}
buildSimBoard();

let simOn = true;
$('#sim-toggle').addEventListener('click', () => {
  simOn = !simOn;
  $('#sim-panel').style.display = simOn ? '' : 'none';
  $('#sim-toggle').textContent = '模擬鏢盤：' + (simOn ? '開' : '關');
});

// ---------- board disconnect: freeze the game, scores are already saved
let boardEverConnected = false;
let freezeDismissed = false;
function setFrozen(lost) {
  // only freeze a game that was being played on a real board
  const visible = lost && boardEverConnected && !freezeDismissed && state && state.phase !== 'gameEnd';
  $('#freeze').hidden = !visible;
  if (!lost) freezeDismissed = false;
}
$('#freeze-continue').addEventListener('click', () => { freezeDismissed = true; $('#freeze').hidden = true; });

// ---------- bridge WebSocket (auto-reconnect)
function connectBridge() {
  const host = location.hostname || 'localhost';
  const ws = new WebSocket(`ws://${host}:8765`);
  ws.onmessage = (msg) => {
    let ev;
    try { ev = JSON.parse(msg.data); } catch (_) { return; }
    if (ev.type === 'board') {
      const el = $('#board-status');
      el.textContent = ev.connected ? '鏢板已連線' : '鏢板未連線';
      el.className = 'status ' + (ev.connected ? 'on' : 'off');
      if (ev.connected) boardEverConnected = true;
      setFrozen(!ev.connected);
    } else if (ev.type === 'hit') {
      dispatch({ kind: 'hit', segment: makeSegment(ev.section, ev.segType) });
    } else if (ev.type === 'changePlayer') {
      requestChangePlayer();
    }
  };
  ws.onclose = () => {
    const el = $('#board-status');
    el.textContent = '橋接未連線（模擬模式可用）';
    el.className = 'status off';
    setFrozen(true);
    setTimeout(connectBridge, 3000);
  };
  ws.onerror = () => ws.close();
}
connectBridge();
