// A small, dependency-free software Canvas 2D for Node, covering the subset
// of the API the texture generator uses: paths (lines, quadratic curves,
// arcs, ellipses, rects), translate/rotate/scale, save/restore, solid and
// linear-gradient fills, round-capped strokes, clip, globalAlpha,
// destination-out, fillRect, get/putImageData. Anti-aliased by 4× vertical
// supersampling with exact horizontal span coverage.

export class ImageData {
  constructor(data, width, height) {
    if (typeof data === 'number') { height = width; width = data; data = new Uint8ClampedArray(width * height * 4); }
    this.data = data; this.width = width; this.height = height;
  }
}

export class Canvas {
  constructor(w = 300, h = 150) { this._w = w; this._h = h; this._alloc(); }
  _alloc() { this.px = new Float32Array(this._w * this._h * 4); this._ctx = null; }
  get width() { return this._w; }
  set width(v) { this._w = v | 0; this._alloc(); }
  get height() { return this._h; }
  set height(v) { this._h = v | 0; this._alloc(); }
  getContext() { return (this._ctx ||= new Context2D(this)); }
  // RGBA8 (straight alpha), as ImageData would give
  rgba() {
    const out = new Uint8ClampedArray(this._w * this._h * 4), p = this.px;
    for (let i = 0; i < p.length; i += 4) {
      const a = p[i + 3];
      out[i + 3] = a * 255 + 0.5;
      if (a > 0) { out[i] = (p[i] / a) * 255 + 0.5; out[i + 1] = (p[i + 1] / a) * 255 + 0.5; out[i + 2] = (p[i + 2] / a) * 255 + 0.5; }
    }
    return out;
  }
}

const NAMED = { white: [1, 1, 1, 1], black: [0, 0, 0, 1], transparent: [0, 0, 0, 0] };
function parseColor(s) {
  if (typeof s !== 'string') return [0, 0, 0, 1];
  s = s.trim().toLowerCase();
  if (NAMED[s]) return NAMED[s];
  if (s[0] === '#') {
    let h = s.slice(1);
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join('');
    const n = (i) => parseInt(h.slice(i, i + 2), 16) / 255;
    return [n(0), n(2), n(4), h.length >= 8 ? n(6) : 1];
  }
  const m = s.match(/rgba?\(([^)]+)\)/);
  if (m) {
    const v = m[1].split(/[ ,/]+/).filter(Boolean).map(parseFloat);
    return [v[0] / 255, v[1] / 255, v[2] / 255, v.length > 3 ? v[3] : 1];
  }
  return [0, 0, 0, 1];
}

class LinearGradient {
  constructor(x0, y0, x1, y1) { this.x0 = x0; this.y0 = y0; this.x1 = x1; this.y1 = y1; this.stops = []; }
  addColorStop(o, c) { this.stops.push([o, parseColor(c)]); this.stops.sort((a, b) => a[0] - b[0]); }
  at(t) {
    const s = this.stops;
    if (!s.length) return [0, 0, 0, 0];
    if (t <= s[0][0]) return s[0][1];
    for (let i = 1; i < s.length; i++) {
      if (t <= s[i][0]) {
        const [o0, c0] = s[i - 1], [o1, c1] = s[i];
        const k = (t - o0) / Math.max(1e-9, o1 - o0);
        return [0, 1, 2, 3].map((j) => c0[j] + (c1[j] - c0[j]) * k);
      }
    }
    return s[s.length - 1][1];
  }
}

const SS = 4; // vertical subsamples per pixel

class Context2D {
  constructor(canvas) {
    this.canvas = canvas;
    this.m = [1, 0, 0, 1, 0, 0];
    this.fillStyle = '#000'; this.strokeStyle = '#000';
    this.lineWidth = 1; this.lineCap = 'butt'; this.lineJoin = 'miter';
    this.globalAlpha = 1; this.globalCompositeOperation = 'source-over';
    this.clipMask = null;
    this.stack = [];
    this.beginPath();
  }
  // ── state ──
  save() {
    this.stack.push({ m: this.m.slice(), fillStyle: this.fillStyle, strokeStyle: this.strokeStyle, lineWidth: this.lineWidth, lineCap: this.lineCap,
      globalAlpha: this.globalAlpha, globalCompositeOperation: this.globalCompositeOperation, clipMask: this.clipMask });
  }
  restore() { const s = this.stack.pop(); if (s) Object.assign(this, s); }
  translate(x, y) { const m = this.m; m[4] += m[0] * x + m[2] * y; m[5] += m[1] * x + m[3] * y; }
  rotate(a) {
    const c = Math.cos(a), s = Math.sin(a), [a0, b0, c0, d0] = this.m;
    this.m[0] = a0 * c + c0 * s; this.m[1] = b0 * c + d0 * s; this.m[2] = -a0 * s + c0 * c; this.m[3] = -b0 * s + d0 * c;
  }
  scale(x, y) { this.m[0] *= x; this.m[1] *= x; this.m[2] *= y; this.m[3] *= y; }
  setTransform(a, b, c, d, e, f) { this.m = [a, b, c, d, e, f]; }
  resetTransform() { this.m = [1, 0, 0, 1, 0, 0]; }
  _tx(x, y) { const m = this.m; return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; }
  _scaleOf() { const m = this.m; return Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1; }
  // ── path ──
  beginPath() { this.subs = []; this.cur = null; }
  moveTo(x, y) { this.cur = [this._tx(x, y)]; this.cur.closed = false; this.subs.push(this.cur); this.last = [x, y]; }
  lineTo(x, y) { if (!this.cur) return this.moveTo(x, y); this.cur.push(this._tx(x, y)); this.last = [x, y]; }
  closePath() { if (this.cur) { this.cur.closed = true; const f = this.cur[0]; this.cur = [f.slice()]; this.cur.closed = false; this.subs.push(this.cur); } }
  quadraticCurveTo(cx, cy, x, y) {
    if (!this.cur) this.moveTo(cx, cy);
    const [x0, y0] = this.last;
    const n = Math.max(4, Math.min(48, Math.ceil(Math.hypot(cx - x0, cy - y0) + Math.hypot(x - cx, y - cy)) * this._scaleOf() / 3));
    for (let i = 1; i <= n; i++) {
      const t = i / n, u = 1 - t;
      this.cur.push(this._tx(u * u * x0 + 2 * u * t * cx + t * t * x, u * u * y0 + 2 * u * t * cy + t * t * y));
    }
    this.last = [x, y];
  }
  bezierCurveTo(c1x, c1y, c2x, c2y, x, y) {
    if (!this.cur) this.moveTo(c1x, c1y);
    const [x0, y0] = this.last, n = 24;
    for (let i = 1; i <= n; i++) {
      const t = i / n, u = 1 - t;
      this.cur.push(this._tx(u * u * u * x0 + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * x, u * u * u * y0 + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * y));
    }
    this.last = [x, y];
  }
  ellipse(x, y, rx, ry, rot, a0, a1, ccw = false) {
    let sweep = a1 - a0;
    if (!ccw && sweep < 0) sweep += Math.PI * 2 * Math.ceil(-sweep / (Math.PI * 2));
    if (ccw && sweep > 0) sweep -= Math.PI * 2 * Math.ceil(sweep / (Math.PI * 2));
    if (Math.abs(a1 - a0) >= Math.PI * 2) sweep = ccw ? -Math.PI * 2 : Math.PI * 2;
    const r = Math.max(Math.abs(rx), Math.abs(ry)) * this._scaleOf();
    const n = Math.max(8, Math.min(128, Math.ceil(Math.abs(sweep) * Math.sqrt(r) * 1.6)));
    const cr = Math.cos(rot), sr = Math.sin(rot);
    for (let i = 0; i <= n; i++) {
      const a = a0 + sweep * (i / n);
      const ex = Math.cos(a) * rx, ey = Math.sin(a) * ry;
      const px = x + ex * cr - ey * sr, py = y + ex * sr + ey * cr;
      if (i === 0 && !this.cur) this.moveTo(px, py); else this.lineTo(px, py);
    }
  }
  arc(x, y, r, a0, a1, ccw) { this.ellipse(x, y, r, r, 0, a0, a1, ccw); }
  rect(x, y, w, h) { this.moveTo(x, y); this.lineTo(x + w, y); this.lineTo(x + w, y + h); this.lineTo(x, y + h); this.closePath(); }
  // ── raster helpers ──
  _polys() { return this.subs.filter((s) => s.length >= 3).map((s) => s); }
  _coverage(polys, { union = false } = {}) {
    // returns { x0, y0, w, h, cov: Float32Array } for the polygons (nonzero)
    const W = this.canvas.width, H = this.canvas.height;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of polys) for (const [x, y] of p) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
    const x0 = Math.max(0, Math.floor(minX)), y0 = Math.max(0, Math.floor(minY));
    const x1 = Math.min(W, Math.ceil(maxX) + 1), y1 = Math.min(H, Math.ceil(maxY) + 1);
    const w = x1 - x0, h = y1 - y0;
    if (w <= 0 || h <= 0) return null;
    const cov = new Float32Array(w * h);
    const one = union ? new Float32Array(w * h) : null;
    const groups = union ? polys.map((p) => [p]) : [polys];
    for (const group of groups) {
      const target = union ? one.fill(0) : cov;
      const edges = [];
      for (const p of group) {
        for (let i = 0; i < p.length; i++) {
          const a = p[i], b = p[(i + 1) % p.length];
          if (a[1] === b[1]) continue;
          edges.push(a[1] < b[1] ? [a[0], a[1], b[0], b[1], 1] : [b[0], b[1], a[0], a[1], -1]);
        }
      }
      const xs = [];
      for (let py = 0; py < h; py++) {
        for (let s = 0; s < SS; s++) {
          const sy = y0 + py + (s + 0.5) / SS;
          xs.length = 0;
          for (const e of edges) if (sy >= e[1] && sy < e[3]) xs.push([e[0] + (sy - e[1]) * (e[2] - e[0]) / (e[3] - e[1]), e[4]]);
          if (xs.length < 2) continue;
          xs.sort((a, b) => a[0] - b[0]);
          let wind = 0;
          for (let i = 0; i < xs.length - 1; i++) {
            wind += xs[i][1];
            if (wind === 0) continue;
            const xa = Math.max(xs[i][0], x0), xb = Math.min(xs[i + 1][0], x1);
            if (xb <= xa) continue;
            const row = py * w;
            const ia = Math.floor(xa), ib = Math.floor(xb);
            if (ia === ib) { target[row + ia - x0] += (xb - xa) / SS; continue; }
            target[row + ia - x0] += (ia + 1 - xa) / SS;
            for (let x = ia + 1; x < ib && x < x1; x++) target[row + x - x0] += 1 / SS;
            if (ib < x1) target[row + ib - x0] += (xb - ib) / SS;
          }
        }
      }
      if (union) for (let i = 0; i < cov.length; i++) { const v = Math.min(1, one[i]); if (v > cov[i]) cov[i] = v; }
    }
    if (!union) for (let i = 0; i < cov.length; i++) if (cov[i] > 1) cov[i] = 1;
    return { x0, y0, w, h, cov };
  }
  _paint(area, style) {
    if (!area) return;
    const { x0, y0, w, h, cov } = area;
    const W = this.canvas.width, px = this.canvas.px, clip = this.clipMask;
    const ga = this.globalAlpha, erase = this.globalCompositeOperation === 'destination-out';
    let solid = null, grad = null, inv = null;
    if (style instanceof LinearGradient) {
      grad = style;
      const [a, b, c, d, e, f] = this._gradM || this.m;
      const det = a * d - b * c || 1;
      inv = [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
    } else solid = parseColor(style);
    const gdx = grad ? grad.x1 - grad.x0 : 0, gdy = grad ? grad.y1 - grad.y0 : 0, gl2 = grad ? gdx * gdx + gdy * gdy || 1 : 1;
    for (let py = 0; py < h; py++) {
      for (let pxi = 0; pxi < w; pxi++) {
        let k = cov[py * w + pxi];
        if (k <= 0) continue;
        const X = x0 + pxi, Y = y0 + py, o = (Y * W + X) * 4;
        if (clip) { k *= clip[Y * W + X]; if (k <= 0) continue; }
        let col = solid;
        if (grad) {
          const ux = inv[0] * (X + 0.5) + inv[2] * (Y + 0.5) + inv[4], uy = inv[1] * (X + 0.5) + inv[3] * (Y + 0.5) + inv[5];
          col = grad.at(((ux - grad.x0) * gdx + (uy - grad.y0) * gdy) / gl2);
        }
        const sa = col[3] * ga * k;
        if (erase) { const keep = 1 - sa; px[o] *= keep; px[o + 1] *= keep; px[o + 2] *= keep; px[o + 3] *= keep; continue; }
        const keep = 1 - sa;
        px[o] = col[0] * sa + px[o] * keep;
        px[o + 1] = col[1] * sa + px[o + 1] * keep;
        px[o + 2] = col[2] * sa + px[o + 2] * keep;
        px[o + 3] = sa + px[o + 3] * keep;
      }
    }
  }
  fill() { this._paint(this._coverage(this._polys()), this.fillStyle); }
  fillRect(x, y, w, h) { const save = [this.subs, this.cur]; this.beginPath(); this.rect(x, y, w, h); this.fill(); [this.subs, this.cur] = save; }
  clearRect(x, y, w, h) { const op = this.globalCompositeOperation; this.globalCompositeOperation = 'destination-out'; this.fillRect(x, y, w, h); this.globalCompositeOperation = op; }
  stroke() {
    const lw = Math.max(0.35, this.lineWidth * this._scaleOf()), r = lw / 2;
    const polys = [];
    const disc = (x, y) => { const n = Math.max(8, Math.min(32, Math.ceil(r * 3))), p = []; for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; p.push([x + Math.cos(a) * r, y + Math.sin(a) * r]); } return p; };
    for (const s of this.subs) {
      const pts = s.closed ? [...s, s[0]] : s;
      if (pts.length < 2) continue;
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
        const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy);
        if (L < 1e-6) continue;
        const nx = (-dy / L) * r, ny = (dx / L) * r;
        polys.push([[ax + nx, ay + ny], [bx + nx, by + ny], [bx - nx, by - ny], [ax - nx, ay - ny]]);
        if (i > 0 && r > 0.6) polys.push(disc(ax, ay)); // round-ish joins
      }
      if (this.lineCap === 'round' && r > 0.5) { polys.push(disc(...pts[0])); polys.push(disc(...pts[pts.length - 1])); }
    }
    if (polys.length) this._paint(this._coverage(polys, { union: true }), this.strokeStyle);
  }
  clip() {
    const W = this.canvas.width, H = this.canvas.height;
    const area = this._coverage(this._polys());
    const mask = new Float32Array(W * H);
    if (area) for (let y = 0; y < area.h; y++) for (let x = 0; x < area.w; x++) mask[(area.y0 + y) * W + area.x0 + x] = area.cov[y * area.w + x];
    if (this.clipMask) for (let i = 0; i < mask.length; i++) mask[i] *= this.clipMask[i];
    this.clipMask = mask;
  }
  createLinearGradient(x0, y0, x1, y1) { this._gradM = this.m.slice(); return new LinearGradient(x0, y0, x1, y1); }
  createImageData(w, h) { return new ImageData(w, h); }
  getImageData(x, y, w, h) {
    const all = this.canvas.rgba(), W = this.canvas.width, out = new ImageData(w, h);
    for (let j = 0; j < h; j++) out.data.set(all.subarray(((y + j) * W + x) * 4, ((y + j) * W + x + w) * 4), j * w * 4);
    return out;
  }
  putImageData(img, x = 0, y = 0) {
    const W = this.canvas.width, px = this.canvas.px, d = img.data;
    for (let j = 0; j < img.height; j++) for (let i = 0; i < img.width; i++) {
      const s = (j * img.width + i) * 4, o = ((y + j) * W + x + i) * 4, a = d[s + 3] / 255;
      px[o] = (d[s] / 255) * a; px[o + 1] = (d[s + 1] / 255) * a; px[o + 2] = (d[s + 2] / 255) * a; px[o + 3] = a;
    }
  }
  drawImage() { /* not needed by the generator */ }
}

// make `document.createElement('canvas')` and `ImageData` work for the
// browser-oriented texture code
export function installCanvasShim() {
  globalThis.ImageData ||= ImageData;
  globalThis.document ||= { createElement: (tag) => (tag === 'canvas' ? new Canvas() : {}) };
}
