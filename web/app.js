import { createGameWithEffects, applyEvent, makeSegment, ranking, getGame, newSeed } from './engine.js';
import { saveGame, loadGame, clearGame } from './session.js';
import { bluetoothSupported, connectGranboard } from './board/granboard.js';
import {
  CONNECTION_KEY, loadConnection, saveConnection, validBridgeUrl, mixedContentBlocked,
} from './board/connection.js';
import { matchRecord, loadHistory, saveHistory, upsert, mergeHistory, leaderboards } from './stats.js';
import {
  createQueue, isQueue, recordResult, addContender, removeContender, stageNames, crowned, standings, contender,
  MIN_PLAYERS, REST_STREAK,
} from './queue.js';

const store = window.localStorage;

const $ = (s) => document.querySelector(s);
const screens = ['menu', 'setup', 'queue', 'game', 'result', 'board'];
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
  } catch { /* audio unavailable */ }
}
const SOUNDS = {
  hit: () => beep(880), miss: () => beep(220, 0.2), bust: () => { beep(160, 0.3); beep(120, 0.4, 0.15); },
  turnEnd: () => beep(660), undo: () => beep(440), heartbeat: () => { beep(70, 0.1); beep(60, 0.12, 0.16); },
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

// only the options shown for the selected game; everything else keeps the game's defaults
function setupOptions() {
  if (selectedGame === 'countup') return { rounds: selectedRounds };
  if (selectedGame === '501') return { startScore: selectedStartScore, doubleOut: $('#double-out').checked };
  return {};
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

document.querySelectorAll('button.game-card[data-game]').forEach((card) => {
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
    options: setupOptions(),
  };
  startGame(lastConfig);
});

function startGame(config) {
  paused = false;
  // fresh seed per game; replay (undo / resume) reuses the one stored in config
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
  setFrozen(false);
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
  // the game is over: a stray dart or RESET on the result screen must not touch it
  if (state.phase === 'gameEnd' && event.kind !== 'undo') return;
  const prev = state;
  const result = applyEvent(state, event);
  state = result.state;
  if (state === prev) return; // ignored event: nothing to save or redraw
  if (event.kind !== 'tick') pendingChangeUntil = 0;
  saveGame(store, state);
  for (const fx of result.effects) {
    if (fx.kind === 'sound' && SOUNDS[fx.id]) SOUNDS[fx.id]();
    if (fx.kind === 'announce') announce(fx.text);
  }
  // a plain countdown second only changes the banner: skip rebuilding the
  // cards and tables (Pi 3B redraws once a second during Hot Potato)
  const onlyClock = event.kind === 'tick' && !result.effects.some((fx) => fx.kind === 'announce')
    && prev.phase === state.phase && prev.current === state.current;
  if (onlyClock) renderBanner();
  else render();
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
function renderBanner() {
  const view = getGame(state.config.game).view;
  const banner = view.banner ? view.banner(state) : '';
  $('#banner').textContent = banner;
  $('#banner').hidden = !banner;
}

function render() {
  if (!state) return;
  const view = getGame(state.config.game).view;
  const timed = !!getGame(state.config.game).onTick;
  $('#btn-pause').hidden = !timed;
  $('#btn-pause').textContent = paused ? '▶ 繼續' : '⏸ 暫停';
  $('#round-label').textContent = view.roundLabel(state) + (timed && paused ? '（暫停中）' : '');
  renderQueueStrip();
  renderBanner();

  const box = $('#players');
  box.innerHTML = '';
  state.players.forEach((p, i) => {
    const isCurrent = i === state.current && state.phase !== 'gameEnd';
    const div = document.createElement('div');
    div.className = 'player' + (isCurrent ? ' current' : '') + (p.eliminated || p.benched ? ' out' : '');
    div.style.setProperty('--pc', p.color);
    const meter = view.meter
      ? `<div class="meter"><div class="meter-fill" style="transform:scale(${Math.max(0.08, Math.min(1, view.meter(p, state))).toFixed(3)})"></div></div>`
      : '';
    const badge = view.badge ? view.badge(p, state) : '';
    div.innerHTML = `<div class="pname">${escapeHtml(p.name)}${badge ? ' <span class="badge">' + escapeHtml(badge) + '</span>' : ''}</div>
      ${meter}
      <div class="pscore">${escapeHtml(String(view.score(p, state)))}</div>
      <div class="psub">${escapeHtml(p.benched ? '旁觀決勝回合' : view.sub(p, state, isCurrent))}</div>`;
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
  renderTable(view);
  renderPicker(view);
  $('#btn-change').textContent = state.phase === 'turnEnd' ? '下一位 ▶' : pendingChange ? '確認換人 ▶' : '換人 ▶';
}

function renderTable(view) {
  const table = $('#game-table');
  const data = view.table ? view.table(state) : null;
  table.hidden = !data;
  if (!data) return;
  const head = '<tr>' + data.columns.map((c, i) =>
    `<th${i > 0 && i - 1 === state.current ? ' class="cur"' : ''}>${escapeHtml(c)}</th>`).join('') + '</tr>';
  const body = data.rows.map((r) => `<tr${r.closed ? ' class="closed"' : ''}><th>${escapeHtml(r.label)}</th>`
    + r.cells.map((c, i) => `<td${i === state.current ? ' class="cur"' : ''}>${escapeHtml(c)}</td>`).join('') + '</tr>').join('');
  table.innerHTML = head + body;
}

// ---------- countdown games: one tick per second while playing
let paused = false;
setInterval(() => {
  if (!state || state.phase === 'gameEnd' || paused || !$('#freeze').hidden) return;
  if (document.visibilityState !== 'visible' || !getGame(state.config.game).onTick) return;
  dispatch({ kind: 'tick', ms: 1000 });
}, 1000);
$('#btn-pause').addEventListener('click', () => { paused = !paused; render(); });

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
  pickerTimer = setTimeout(() => {
    if (state && state.phase === 'selectTarget') dispatch({ kind: 'selectTarget', playerId: st.auto(state) });
  }, st.timeoutMs ?? 10_000);
}

function renderResult() {
  // the 900ms delay can outlive the game (quit / undo before it fires)
  if (!state || state.phase !== 'gameEnd') return;
  const view = getGame(state.config.game).view;
  const queueResult = recordQueueResult();
  recordMatch();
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
  renderQueueNext(queueResult);
  show('result');
}

// ---------- match history & leaderboards (local + SQLite on the bridge)
let matchHistory = loadHistory(store);
let recordedGame = null; // the finished state already recorded (render can run twice)
let bridgeWs = null;

/** the bridge stores what the match was, not our local sync flag */
function toWire(rec) {
  const copy = { ...rec };
  delete copy.synced;
  return copy;
}

function sendToBridge(msg) {
  if (bridgeWs && bridgeWs.readyState === WebSocket.OPEN) bridgeWs.send(JSON.stringify(msg));
}

function recordMatch() {
  if (!state || recordedGame === state) return;
  recordedGame = state;
  const rec = { ...matchRecord(state, Date.now()), synced: false };
  matchHistory = upsert(matchHistory, rec);
  saveHistory(store, matchHistory);
  sendToBridge({ type: 'saveMatch', match: toWire(rec) });
}

function syncHistory() {
  for (const rec of matchHistory.filter((r) => !r.synced)) sendToBridge({ type: 'saveMatch', match: toWire(rec) });
  sendToBridge({ type: 'history' });
}

function onBridgeStats(ev) {
  if (ev.type === 'matchSaved') {
    matchHistory = matchHistory.map((r) => (r.id === ev.id ? { ...r, synced: true } : r));
    saveHistory(store, matchHistory);
  } else if (ev.type === 'history' && Array.isArray(ev.records)) {
    matchHistory = mergeHistory(matchHistory, ev.records);
    saveHistory(store, matchHistory);
    if ($('#screen-board').classList.contains('active')) renderBoard();
  }
}

function renderBoard() {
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
  $('#board-sync').textContent = matchHistory.length
    ? `共 ${matchHistory.length} 場${matchHistory.some((r) => !r.synced) ? '，部分還沒存到鏢板主機' : ''}`
    : '';
}
$('#open-board').addEventListener('click', () => { renderBoard(); show('board'); sendToBridge({ type: 'history' }); });
$('#board-back').addEventListener('click', () => show('menu'));

// ---------- Queue King session (web/queue.js holds the rules)
const QUEUE_KEY = 'granboard.queue.v1';
const QUEUE_NEXT_SECONDS = 8;
/** @type {import('./queue.js').QueueState | null} */
let queue = null;
let queueDraft = []; // names registered before the session starts
let queueGame = 'countup';
let queueCountdown = null;

function saveQueue() {
  try {
    if (queue) store.setItem(QUEUE_KEY, JSON.stringify(queue));
    else store.removeItem(QUEUE_KEY);
  } catch { /* storage unavailable */ }
}
try { queue = JSON.parse(store.getItem(QUEUE_KEY) || 'null'); } catch { queue = null; }
if (queue !== null && !isQueue(queue)) { queue = null; saveQueue(); } // corrupt save: start fresh

const isQueueMatch = (s) => !!(queue && s && s.config.options.queueMatch === queue.matchNo);

function startQueueMatch() {
  if (!queue) return;
  clearTimeout(queueCountdown);
  lastConfig = {
    game: queue.match.game,
    players: stageNames(queue),
    options: { ...queue.match.options, queueMatch: queue.matchNo },
  };
  startGame(lastConfig);
}

/** Feed the finished bout into the queue once; returns the winner's name or null. */
let queueRecordedSeed = null; // one queue result per game, even if the result screen is drawn twice
let queueRecordedWinner = null;
function recordQueueResult() {
  if (!isQueueMatch(state)) return null;
  if (queueRecordedSeed === state.config.options.seed) return queueRecordedWinner;
  const winnerIdx = state.winnerIds.map((id) => state.players.findIndex((p) => p.id === id));
  queue = recordResult(queue, winnerIdx);
  saveQueue();
  queueRecordedSeed = state.config.options.seed;
  queueRecordedWinner = contender(queue, queue.lastWinner).name;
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
  const w = contender(queue, queue.lastWinner);
  const rested = queue.restedChampion
    ? `${w.name} 連勝 ${REST_STREAK} 場進名人堂，下場休息！`
    : `${w.name} 守住擂台（連勝 ${w.streak}）${w.streak >= 3 ? ' 👑' : ''}`;
  const [a, b] = stageNames(queue);
  $('#queue-next-text').textContent = `${rested} · 下一場：${a} vs ${b}`;
  let left = QUEUE_NEXT_SECONDS;
  const tick = () => {
    $('#queue-next-count').textContent = `${left} 秒後自動開始（可按「下一場」跳過）`;
    if (left-- <= 0) return startQueueMatch();
    queueCountdown = setTimeout(tick, 1000);
  };
  tick();
}

function renderQueueStrip() {
  const strip = $('#queue-strip');
  if (!isQueueMatch(state)) { strip.hidden = true; return; }
  const holder = contender(queue, queue.stage[0]);
  const line = queue.queue.map((id) => contender(queue, id).name).join(' → ') || '（沒人排隊）';
  strip.textContent = `擂台第 ${queue.matchNo} 場 · ${crowned(queue) ? '👑 ' : ''}${holder.name}`
    + `${holder.streak ? `（連勝 ${holder.streak}）` : ''} · 排隊：${line}`;
  strip.hidden = false;
}

function openQueueScreen() {
  renderQueueScreen();
  show('queue');
}

function renderQueueScreen() {
  const inSession = !!queue;
  $('#queue-setup').hidden = inSession;
  $('#queue-end').hidden = !inSession;
  $('#queue-start').textContent = inSession ? `開始第 ${queue.matchNo} 場` : '開始擂台';
  const roster = $('#queue-roster');
  roster.innerHTML = '';
  /** @type {{ id: string, name: string, tag: string }[]} */
  let rows;
  if (inSession) {
    const [h, c] = queue.stage;
    const holder = contender(queue, h);
    rows = [
      { id: h, name: holder.name, tag: `擂主${holder.streak ? '・連勝 ' + holder.streak : ''}${crowned(queue) ? ' 👑' : ''}` },
      { id: c, name: contender(queue, c).name, tag: '挑戰者' },
      ...queue.queue.map((id, i) => ({ id, name: contender(queue, id).name, tag: `排隊 ${i + 1}` })),
    ];
    const fame = queue.hallOfFame.map((f) => `${f.name}（${f.streak} 連勝）`).join('、');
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
      if (inSession) { queue = removeContender(queue, r.id); saveQueue(); } else queueDraft.splice(Number(r.id), 1);
      renderQueueScreen();
    });
    div.appendChild(del);
    roster.appendChild(div);
  }
  const count = inSession ? queue.roster.length : queueDraft.length;
  $('#queue-start').disabled = count < MIN_PLAYERS;
}

$('#open-queue').addEventListener('click', openQueueScreen);
document.querySelectorAll('#queue-game button').forEach((btn) => {
  btn.addEventListener('click', () => {
    queueGame = btn.dataset.game;
    document.querySelectorAll('#queue-game button').forEach((b) => b.classList.toggle('sel', b === btn));
  });
});
function addQueueName() {
  const name = $('#queue-name').value.trim();
  if (!name) return;
  if (queue) { queue = addContender(queue, name); saveQueue(); } else queueDraft.push(name);
  $('#queue-name').value = '';
  renderQueueScreen();
}
$('#queue-add').addEventListener('click', addQueueName);
$('#queue-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') addQueueName(); });
$('#queue-back').addEventListener('click', () => show('menu'));
$('#queue-start').addEventListener('click', () => {
  if (!queue) {
    const match = queueGame === '501'
      ? { game: '501', options: { startScore: 301 } }
      : { game: 'countup', options: { rounds: 4 } };
    queue = createQueue(queueDraft, match);
    queueDraft = [];
    saveQueue();
  }
  startQueueMatch();
});
$('#queue-next-go').addEventListener('click', startQueueMatch);
$('#queue-roster-btn').addEventListener('click', () => { clearTimeout(queueCountdown); openQueueScreen(); });
$('#queue-end').addEventListener('click', () => {
  if (!queue) return;
  const final = standings(queue);
  const fame = queue.hallOfFame.map((f) => `${f.name}（${f.streak} 連勝）`).join('、');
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
  show('result');
});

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

// ---------- board connection: Pi bridge, Bluetooth straight from the browser, or sim only
function isBoardSegment(section, segType) {
  if (section === 25) return segType === 'single' || segType === 'double';
  return Number.isInteger(section) && section >= 1 && section <= 20
    && (segType === 'single' || segType === 'double' || segType === 'triple');
}

const hadSavedConnection = (() => { try { return store.getItem(CONNECTION_KEY) !== null; } catch { return false; } })();
let connection = loadConnection(store, location, bluetoothSupported());
let bridgeGen = 0; // bumps on every switch so an old socket never reconnects
/** @type {{ name: string, disconnect: () => void } | null} */
let btBoard = null;

function setStatus(text, on) {
  const el = $('#board-status');
  el.textContent = text;
  el.className = 'status ' + (on ? 'on' : 'off');
}

function onBoardConnection(connected, label) {
  setStatus(connected ? label : '鏢板未連線', connected);
  if (connected) boardEverConnected = true;
  setFrozen(!connected);
  renderConnPanel();
}

function onBoardHit(section, segType) {
  if (!isBoardSegment(section, segType)) return; // never trust the wire blindly
  dispatch({ kind: 'hit', segment: makeSegment(section, segType) });
}

function connectBridge(url, gen) {
  if (gen !== bridgeGen) return;
  const ws = new WebSocket(url);
  bridgeWs = ws;
  ws.onopen = syncHistory;
  ws.onmessage = (msg) => {
    let ev;
    try { ev = JSON.parse(msg.data); } catch { return; }
    onBridgeStats(ev);
    if (ev.type === 'board') onBoardConnection(!!ev.connected, '鏢板已連線（Pi 橋接）');
    else if (ev.type === 'hit') onBoardHit(ev.section, ev.segType);
    else if (ev.type === 'changePlayer') requestChangePlayer();
  };
  ws.onclose = () => {
    if (gen !== bridgeGen) return;
    setStatus('橋接未連線（模擬鏢盤可用）', false);
    setFrozen(true);
    setTimeout(() => connectBridge(url, gen), 3000);
  };
  ws.onerror = () => ws.close();
}

function stopSources() {
  bridgeGen++;
  if (bridgeWs) { const ws = bridgeWs; bridgeWs = null; ws.close(); }
  if (btBoard) { const b = btBoard; btBoard = null; b.disconnect(); }
}

function startConnection() {
  stopSources();
  const { mode, bridgeUrl } = connection;
  if (mode === 'bridge') {
    if (mixedContentBlocked(location.protocol, bridgeUrl)) {
      setStatus('橋接位址被瀏覽器擋下，點這裡設定', false);
    } else {
      setStatus('連線橋接中…', false);
      connectBridge(bridgeUrl, bridgeGen);
    }
  } else if (mode === 'bluetooth') {
    setStatus(bluetoothSupported() ? '藍牙未連線，點這裡連線' : '這個瀏覽器不支援藍牙', false);
  } else {
    setStatus('模擬模式', false);
  }
  renderConnPanel();
}

async function connectBluetooth() {
  if (!bluetoothSupported()) return;
  stopSources();
  setStatus('藍牙連線中…', false);
  $('#conn-hint').textContent = '請在瀏覽器跳出的清單選你的 GranBoard。';
  try {
    btBoard = await connectGranboard({
      onEvent: (ev) => (ev.kind === 'reset' ? requestChangePlayer() : onBoardHit(ev.section, ev.segType)),
      onConnection: (c) => onBoardConnection(c, `鏢板已連線（藍牙：${btBoard ? btBoard.name : 'GranBoard'}）`),
    });
    onBoardConnection(true, `鏢板已連線（藍牙：${btBoard.name}）`);
  } catch (err) {
    btBoard = null;
    const cancelled = err && err.name === 'NotFoundError';
    setStatus(cancelled ? '藍牙未連線，點這裡連線' : '藍牙連線失敗，點這裡重試', false);
    $('#conn-hint').textContent = cancelled
      ? '沒有選到鏢板。確認鏢板已開機、沒被其他手機或 App 連著，再按一次。'
      : `連線失敗：${err && err.message ? err.message : err}`;
  }
}

function renderConnPanel() {
  const { mode, bridgeUrl } = connection;
  for (const b of document.querySelectorAll('#conn-modes button')) {
    b.classList.toggle('selected', b.dataset.mode === mode);
  }
  $('#conn-bt').hidden = mode !== 'bluetooth';
  $('#conn-bridge').hidden = mode !== 'bridge';
  if (document.activeElement !== $('#conn-url')) $('#conn-url').value = bridgeUrl;
  $('#conn-bt-connect').disabled = !bluetoothSupported();
  $('#conn-bt-connect').textContent = btBoard ? `重新選擇鏢板（目前：${btBoard.name}）` : '連線鏢板';
  let hint = '';
  if (mode === 'bluetooth' && !bluetoothSupported()) {
    hint = window.isSecureContext
      ? '這個瀏覽器不支援藍牙直連，請用電腦或 Android 的 Chrome／Edge（iPhone、iPad 不支援）。'
      : '藍牙直連只能在 https 或 localhost 網址使用。';
  } else if (mode === 'bridge' && mixedContentBlocked(location.protocol, bridgeUrl)) {
    hint = 'https 網頁不能連 ws:// 的橋接。請改用藍牙直連，或在 Pi 上開 http://localhost:8000。';
  } else if (mode === 'bridge' && !/^wss?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(bridgeUrl)) {
    hint = `從別台裝置連 Pi 橋接時，Pi 上要這樣啟動：bridge.py --host 0.0.0.0 --allow-origin ${location.origin}`;
  } else if (mode === 'sim') {
    hint = '只用畫面上的模擬鏢盤，不連實體鏢板。';
  }
  if (hint || !$('#conn-hint').textContent) $('#conn-hint').textContent = hint;
}

function openConnPanel() { $('#conn-hint').textContent = ''; renderConnPanel(); $('#conn').hidden = false; }
$('#conn-open').addEventListener('click', openConnPanel);
$('#board-status').addEventListener('click', openConnPanel);
$('#conn-close').addEventListener('click', () => { $('#conn').hidden = true; });
for (const b of document.querySelectorAll('#conn-modes button')) {
  b.addEventListener('click', () => {
    connection = { ...connection, mode: /** @type {any} */ (b.dataset.mode) };
    saveConnection(store, connection);
    $('#conn-hint').textContent = '';
    startConnection();
  });
}
$('#conn-bt-connect').addEventListener('click', connectBluetooth);
$('#conn-url-save').addEventListener('click', () => {
  const url = $('#conn-url').value.trim();
  if (!validBridgeUrl(url)) { $('#conn-hint').textContent = '位址格式要像 ws://192.168.1.20:8765'; return; }
  connection = { mode: 'bridge', bridgeUrl: url };
  saveConnection(store, connection);
  $('#conn-hint').textContent = '';
  startConnection();
});

startConnection();
// first visit away from the Pi kiosk: show how to connect instead of a silent red pill
if (!hadSavedConnection && connection.mode !== 'bridge') openConnPanel();
