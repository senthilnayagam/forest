// Horizontal envelopes in height units. Retain the offset from the base so
// leaning trunks influence the score. Both inputs use the same scanlines.
const ROWS = 96;
function normalize(rows, base, height) {
  return Array.from({ length: ROWS }, (_, i) => {
    const span = rows[Math.floor((i + .5) / ROWS * rows.length)];
    return span && span.map(x => (x - base) / height);
  });
}

export function referenceProfile(points, aspect) {
  if (!points || points.length < 3 || !(aspect > 0)) return null;
  const top = Math.min(...points.map(p => p[1]));
  const bottom = Math.max(...points.map(p => p[1]));
  const h = bottom - top;
  if (h < .02) return null;
  const rows = Array.from({length: ROWS}, (_, i) => {
    const y = top + (i + .5) * h / ROWS;
    const xs = [];
    points.forEach(([x0,y0], j) => {
      const [x1,y1] = points[(j + 1) % points.length];
      if ((y0 > y) !== (y1 > y)) xs.push(aspect * (x0 + (x1-x0)*(y-y0)/(y1-y0)));
    });
    return xs.length ? [Math.min(...xs), Math.max(...xs)] : null;
  });
  const foot = rows.at(-1);
  if (!foot || !rows.some(r => r && r[1] - r[0] > .02)) return null;
  return normalize(rows, (foot[0]+foot[1])/2, h);
}

export function modelProfile(rgba, size) {
  const rows = [];
  for (let y = size - 1; y >= 0; y--) {
    let min = size, max = -1;
    for (let x = 0; x < size; x++) if (rgba[(y * size + x)*4 + 3] > 127) {
      min = Math.min(min,x); max = x;
    }
    if (max >= min || rows.length) rows.push(max >= min ? [min,max+1] : null);
  }
  while (rows.length && !rows.at(-1)) rows.pop();
  return rows.length ? normalize(rows, size/2, rows.length) : null;
}

export function overlap(a,b) {
  if (!a || !b) return null;
  let intersection = 0, total = 0;
  for (let i=0; i<ROWS; i++) {
    const [l,r] = a[i] || [0,0], [u,v] = b[i] || [0,0];
    intersection += Math.max(0, Math.min(r,v)-Math.max(l,u));
    total += r-l+v-u;
  }
  return total ? 100 * intersection / (total - intersection) : null;
}
