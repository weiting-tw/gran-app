import { createGame, applyEvent, makeSegment, checkoutHint, ranking } from './engine.js';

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

function maxPlayers() { return selectedGame === 'countup' ? 6 : 4; } // GDD: Count Up 1-6, 501 1-4

function syncSetup() {
  const is501 = selectedGame === '501';
  $('#setup-title').textContent = is501 ? selectedStartScore + ' 倒扣賽' : 'Count Up 累分挑戰';
  $('#double-out-row').hidden = !is501;
  $('#start-score-row').hidden = !is501;
  $('#rounds-row').hidden = is501;
  if (playerCount > maxPlayers()) playerCount = maxPlayers();
  document.querySelectorAll('#player-count button').forEach((b) => {
    b.hidden = Number(b.dataset.count) > maxPlayers();
    b.classList.toggle('sel', Number(b.dataset.count) === playerCount);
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
  state = createGame(config);
  show('game');
  render();
}

// ---------- engine dispatch + effects
function dispatch(event) {
  if (!state) return;
  const result = applyEvent(state, event);
  state = result.state;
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
  const is501 = state.config.game === '501';
  $('#round-label').textContent = is501
    ? `${state.config.options.startScore} · ROUND ${state.round} / ${state.config.options.maxRounds}`
    : state.tiebreak
      ? '⚔ 決勝回合 TIEBREAK'
      : `ROUND ${Math.min(state.round, state.config.options.rounds)} / ${state.config.options.rounds}`;

  const box = $('#players');
  box.innerHTML = '';
  state.players.forEach((p, i) => {
    const div = document.createElement('div');
    div.className = 'player' + (i === state.current && state.phase !== 'gameEnd' ? ' current' : '');
    div.style.setProperty('--pc', p.color);
    const sub = is501
      ? (i === state.current && state.phase === 'aiming' ? '投鏢中' : '')
      : `最高單鏢 ${p.bestDart}${p.tonCount ? ' · TON×' + p.tonCount : ''}`;
    div.innerHTML = `<div class="pname">${escapeHtml(p.name)}</div>
      <div class="pscore">${is501 ? p.remaining : p.score}</div>
      <div class="psub">${sub}</div>`;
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
  if (state.phase === 'turnEnd') {
    const lt = state.lastTurn;
    hint.textContent = lt
      ? `${state.players.find((p) => p.id === lt.playerId).name} 本回合 ${lt.bust ? 'BUST 作廢' : lt.total + ' 分'} — 拔鏢後按換人（或鏢板 RESET 鍵）`
      : '';
  } else if (is501 && state.phase === 'aiming') {
    const p = state.players[state.current];
    const route = checkoutHint(p.remaining, 3 - state.darts.length, state.config.options.doubleOut);
    hint.textContent = route ? 'Checkout 路線：' + route.join(' → ') : '';
  } else {
    hint.textContent = '';
  }
  $('#btn-change').textContent = state.phase === 'turnEnd' ? '下一位 ▶' : '換人 ▶';
}

function renderResult() {
  // the 900ms delay can outlive the game (quit / undo before it fires)
  if (!state || state.phase !== 'gameEnd') return;
  const is501 = state.config.game === '501';
  $('#result-title').textContent = is501
    ? `🏆 ${state.config.options.startScore} 結算`
    : '🏆 Count Up 結算';
  $('#result-note').textContent = !is501 && state.decidedBy === 'bestDart'
    ? '平手加賽後以最高單鏢決勝'
    : !is501 && state.decidedBy === 'joint'
      ? '加賽與最高單鏢皆平手，並列冠軍'
      : '';
  const list = $('#result-list');
  list.innerHTML = '';
  ranking(state).forEach((p, i) => {
    const row = document.createElement('div');
    row.className = 'result-row' + (state.winnerIds.includes(p.id) ? ' first' : '');
    row.innerHTML = `<span class="rank">${i + 1}</span>
      <span class="rname" style="color:${p.color}">${escapeHtml(p.name)}${state.winnerIds.includes(p.id) ? ' 👑' : ''}</span>
      <span class="rscore">${is501 ? '剩 ' + p.remaining : p.score + '（最高單鏢 ' + p.bestDart + '）'}</span>`;
    list.appendChild(row);
  });
  show('result');
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

$('#btn-miss').addEventListener('click', () => dispatch({ kind: 'miss' }));
$('#btn-undo').addEventListener('click', () => dispatch({ kind: 'undo' }));
$('#btn-change').addEventListener('click', () => dispatch({ kind: 'changePlayer' }));
$('#game-quit').addEventListener('click', () => { state = null; show('menu'); });
$('#result-menu').addEventListener('click', () => { state = null; show('menu'); });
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
    } else if (ev.type === 'hit') {
      dispatch({ kind: 'hit', segment: makeSegment(ev.section, ev.segType) });
    } else if (ev.type === 'changePlayer') {
      dispatch({ kind: 'changePlayer' });
    }
  };
  ws.onclose = () => {
    const el = $('#board-status');
    el.textContent = '橋接未連線（模擬模式可用）';
    el.className = 'status off';
    setTimeout(connectBridge, 3000);
  };
  ws.onerror = () => ws.close();
}
connectBridge();
