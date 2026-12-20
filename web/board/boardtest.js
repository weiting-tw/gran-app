// Board test screen: every signal from the real board is shown as the area it was read as
// (inner / outer single apart), lit on a drawn board, and listed with its raw value.
// Signals the table doesn't know show their raw value so they can be reported (issue #6).
import { describeSignal, ALL_SEGMENT_KEYS } from './granboard.js';
import { drawDartboard } from './dartboard.js';

const LOG_MAX = 60;

/**
 * @param {{ board: HTMLElement, last: HTMLElement, raw: HTMLElement, progress: HTMLElement, log: HTMLElement }} el
 */
export function createBoardTest(el) {
  const svg = drawDartboard();
  el.board.replaceChildren(svg);
  /** @type {Set<string>} */
  const tested = new Set();
  /** @type {string[]} */
  const lines = [];

  function renderProgress() {
    el.progress.textContent = `已測 ${tested.size} / ${ALL_SEGMENT_KEYS.length} 格（還沒打到的格子在鏢盤上是暗的）`;
  }

  function reset() {
    tested.clear();
    lines.length = 0;
    el.log.replaceChildren();
    el.last.textContent = '打一鏢試試';
    el.last.className = '';
    el.raw.textContent = '';
    for (const seg of svg.querySelectorAll('.seg')) seg.classList.remove('tested', 'lit');
    renderProgress();
  }

  /**
   * One signal from the board.
   * @param {string} raw raw key ("51-46-52-64"); empty when the source only sent a decoded hit
   * @param {{ section?: number, segType?: string } | null} [fallback] hit decoded by the Pi bridge
   */
  function signal(raw, fallback = null) {
    const info = describeSignal(raw, fallback);
    const time = new Date().toLocaleTimeString('zh-TW', { hour12: false });
    el.last.textContent = info.kind === 'unknown' ? `不認識的訊號：${raw}` : info.label;
    el.last.className = info.kind;
    el.raw.textContent = raw ? `原始值 ${raw}` : '';
    for (const seg of svg.querySelectorAll('.lit')) seg.classList.remove('lit');
    if (info.key) {
      tested.add(info.key);
      const seg = svg.querySelector(`[data-key="${info.key}"]`);
      if (seg) seg.classList.add('tested', 'lit');
    }
    const text = info.kind === 'unknown'
      ? `${time}  不認識的訊號  原始值 ${raw}（請記下實際打中哪一格）`
      : `${time}  ${info.label}${raw ? `  原始值 ${raw}` : ''}`;
    lines.unshift(text);
    if (lines.length > LOG_MAX) lines.length = LOG_MAX;
    const li = document.createElement('li');
    li.textContent = text;
    if (info.kind === 'unknown') li.className = 'unknown';
    el.log.prepend(li);
    while (el.log.children.length > LOG_MAX) el.log.lastElementChild?.remove();
    renderProgress();
  }

  /** The log as plain text, newest first, for pasting into the issue. */
  function logText() {
    return [`鏢板測試：已測 ${tested.size} / ${ALL_SEGMENT_KEYS.length} 格`, ...lines].join('\n');
  }

  reset();
  return { signal, reset, logText, tested };
}
