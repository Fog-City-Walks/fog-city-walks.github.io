// "Spot the style": the app's VictorianStylesDiagram.swift as SVG, in the same 360 × 226 space.

const EAVE = 50, GROUND = 146, WALL = 170, BAY = 13;
const ink = 'stroke="var(--ink)" fill="none"', accent = 'stroke="var(--red)"';
const rect = (x, y, w, h, attrs) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" ${attrs}/>`;
const path = (d, attrs) => `<path d="${d}" ${attrs}/>`;
const tint = o => `fill="var(--red)" fill-opacity="${o}" stroke="none"`;
const windows = (columns, top) => columns.map(([x, w]) =>
  [6, 48].map(dy => rect(x, top + dy, w, 28, `${ink} stroke-opacity=".7"`)).join('')).join('');

function house(style, ox) {
  const left = ox + 15, right = ox + 105, line = `${ink} stroke-width="1.4"`;
  const feature = `${accent} fill="none" stroke-width="1.8"`;
  let s = rect(left, EAVE, 90, GROUND - EAVE, line);
  if (style === 0) {
    s += rect(left - 3, EAVE - 6, 96, 6, line);
    for (let x = left + 4; x <= right - 6; x += 11) s += rect(x, EAVE, 3, 6, line);
  } else {
    s += path(`M${left - 3} ${EAVE}L${ox + 60} ${EAVE - 30}L${right + 3} ${EAVE}`, line);
  }
  if (style === 2) {
    let d = '';
    for (let y = EAVE - 2; y >= EAVE - 26; y -= 6) for (let x = left; x <= right; x += 6) d += `M${x + 6} ${y}a3 3 0 0 1-6 0`;
    s += `<clipPath id="gable"><path d="M${left} ${EAVE}L${ox + 60} ${EAVE - 28}L${right} ${EAVE}z"/></clipPath>`
      + path(d, `${accent} fill="none" clip-path="url(#gable)"`);
  }
  s += rect(right - 24, GROUND - 38, 16, 38, line) + path(`M${right - 28} ${GROUND - 4}H${right - 4}`, line);

  const x = left + 5, y = EAVE + 12, h = GROUND - y, mid = x + 26, end = x + 52;
  let plan;
  if (style === 0) {
    s += rect(x, y, 12, h, tint(.28)) + rect(end - 12, y, 12, h, tint(.28)) + rect(x + 12, y, 28, h, tint(.12))
      + windows([[x + 3, 6], [x + 17, 18], [end - 9, 6]], y)
      + path(`M${x} ${y}H${end}V${GROUND}H${x}zM${x + 12} ${y}v${h}M${end - 12} ${y}v${h}`, feature);
    plan = `M${x} ${WALL}l12 ${BAY}h28l12-${BAY}`;
  } else if (style === 1) {
    s += rect(x, y, 52, h, tint(.12)) + windows([[x + 7, 15], [mid + 4, 15]], y)
      + path(`M${x} ${y}H${end}V${GROUND}H${x}zM${x + 3} ${y}v${h}M${mid} ${y}v${h}M${end - 3} ${y}v${h}M${x} ${y + h / 2}H${end}`, feature);
    plan = `M${x} ${WALL}v${BAY}h52v-${BAY}`;
  } else {
    const tx = left - 4, top = EAVE - 2;
    const tower = `M${tx} ${top}h32V${GROUND}h-32zM${tx - 3} ${top}L${tx + 16} ${top - 34}L${tx + 35} ${top}z`;
    s += path(tower, 'fill="var(--card)" stroke="none"') + path(tower, tint(.12))
      + path(`M${tx + 5} ${top}V${GROUND}M${tx + 27} ${top}V${GROUND}`, `${accent} stroke-opacity=".5"`)
      + windows([[tx + 10, 12]], top + 10) + path(tower, feature);
    plan = `M${tx} ${WALL}a16 16 0 1 0 32 0a16 16 0 1 0-32 0`;
  }
  s += path(`M${left} ${WALL}H${right}`, line)
    + path(plan, 'fill="var(--card)" stroke="none"') + path(plan, `${accent} stroke-width="1.8" fill="var(--red)" fill-opacity=".18"`);
  const text = (tx, ty, size, extra, words) => `<text x="${tx}" y="${ty}" font-size="${size}" text-anchor="middle" stroke="none" ${extra}>${words}</text>`;
  const quiet = 'fill="var(--soft)"';
  return s + text(ox + 86, WALL - 5, 8.5, quiet, 'from above')
    + text(ox + 60, 208, 13, 'fill="var(--ink)" font-weight="600"', ['Italianate', 'Stick', 'Queen Anne'][style])
    + text(ox + 60, 222, 11, quiet, ['slanted bay', 'square bay', 'tower &amp; shingles'][style]);
}

export const figures = {
  victorianStyles: () => `<svg viewBox="0 0 360 226" role="img" aria-label="Three Victorian styles. Italianate: a bay window with slanted sides and a flat roof. Stick: a square bay window with strips of trim. Queen Anne: a round tower with a pointed roof and shingled gable." stroke-linejoin="round">${[0, 1, 2].map(i => house(i, i * 120)).join('')}</svg>`,
};

/** Marks along-the-way spots, like the app does. Our own drawing: Apple's symbols may not be used on websites. */
export const binoculars = '<svg class="binoculars" viewBox="0 0 24 24" aria-hidden="true"><g fill="currentColor"><rect x="5.6" y="3" width="4.6" height="3" rx="1.1"/><rect x="13.8" y="3" width="4.6" height="3" rx="1.1"/><path d="M5.4 7H10.4V16.6A4.2 4.2 0 1 1 2.1 15.6L4 8.1A1.45 1.45 0 0 1 5.4 7ZM18.6 7H13.6V16.6A4.2 4.2 0 1 0 21.9 15.6L20 8.1A1.45 1.45 0 0 0 18.6 7Z"/><rect x="10" y="8.6" width="4" height="4.4"/></g></svg>';
