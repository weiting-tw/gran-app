// The dartboard drawn as SVG: the on-screen board in a game and the board test screen.
// Every area carries data-key (same key as granboard.js segmentKey) so a screen can light it up.
import { segmentKey } from './granboard.js';

const NS = 'http://www.w3.org/2000/svg';
const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

/** @param {number} cx @param {number} cy @param {number} r0 @param {number} r1 @param {number} a0 @param {number} a1 */
function wedge(cx, cy, r0, r1, a0, a1) {
  /** @param {number} r @param {number} a */
  const p = (r, a) => [cx + r * Math.sin(a), cy - r * Math.cos(a)];
  const [x0, y0] = p(r1, a0), [x1, y1] = p(r1, a1), [x2, y2] = p(r0, a1), [x3, y3] = p(r0, a0);
  return `M${x0},${y0} A${r1},${r1} 0 0 1 ${x1},${y1} L${x2},${y2} A${r0},${r0} 0 0 0 ${x3},${y3} Z`;
}

/**
 * Draw the board. onHit is called when an area is clicked (left out: nothing is clickable).
 * @param {((section: number, segType: 'single' | 'double' | 'triple', ring?: 'inner' | 'outer') => void)} [onHit]
 * @returns {SVGSVGElement}
 */
export function drawDartboard(onHit) {
  const svg = /** @type {SVGSVGElement} */ (document.createElementNS(NS, 'svg'));
  svg.setAttribute('viewBox', '0 0 200 200');
  /** @type {[number, number, 'single' | 'double' | 'triple', 'inner' | 'outer' | undefined][]} */
  const rings = [ // [r0, r1, segType, ring]
    [88, 98, 'double', undefined], [58, 88, 'single', 'outer'], [48, 58, 'triple', undefined], [18, 48, 'single', 'inner'],
  ];
  ORDER.forEach((num, i) => {
    const a0 = (i - 0.5) * Math.PI / 10, a1 = (i + 0.5) * Math.PI / 10;
    for (const [r0, r1, segType, ring] of rings) {
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', wedge(100, 100, r0, r1, a0, a1));
      const colored = segType !== 'single';
      path.setAttribute('fill', colored ? (i % 2 ? '#2e7d32' : '#c62828') : (i % 2 ? '#e8dcc0' : '#222'));
      path.setAttribute('class', 'seg');
      path.dataset.key = segmentKey(num, segType, ring);
      if (onHit) path.addEventListener('click', () => onHit(num, segType, ring));
      svg.appendChild(path);
    }
    const label = document.createElementNS(NS, 'text');
    const a = i * Math.PI / 10;
    label.setAttribute('x', String(100 + 93 * Math.sin(a)));
    label.setAttribute('y', String(100 - 93 * Math.cos(a) + 4));
    label.setAttribute('text-anchor', 'middle');
    label.textContent = String(num);
    svg.appendChild(label);
  });
  /** @type {[number, 'single' | 'double', string][]} */
  const bulls = [[18, 'single', '#2e7d32'], [9, 'double', '#c62828']];
  for (const [r, segType, fill] of bulls) {
    const c = document.createElementNS(NS, 'circle');
    c.setAttribute('cx', '100'); c.setAttribute('cy', '100'); c.setAttribute('r', String(r));
    c.setAttribute('fill', fill);
    c.setAttribute('class', 'seg');
    c.dataset.key = segmentKey(25, segType);
    if (onHit) c.addEventListener('click', () => onHit(25, segType));
    svg.appendChild(c);
  }
  return svg;
}
