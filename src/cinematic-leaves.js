// Optional, additive LOD0 detail. The atlas stays in place behind these
// blades, so even a large crown has a bounded, single-draw-call overlay.
import * as THREE from 'three';
import { hashSeed, makeRng } from './rng.js';
import { patchWind } from './wind.js';

const MAX_BLADES = 7200;
const ROWS = 6;
const V = THREE.Vector3;

// length in leaf.size units, width/length, number of leaflet pairs
const shapes = {
  mango: [1.85, 0.25, 0], banyan: [1.4, 0.63, 0], teak: [1.55, 0.64, 0],
  bamboo: [1.8, 0.15, 0], neem: [0.6, 0.26, 4], tamarind: [0.26, 0.43, 7],
  raintree: [0.4, 0.54, 4], poplar: [1.25, .86, 0], willow: [1.85, .17, 0],
  eucalyptus: [1.75, .18, 0], olive: [1.35, .22, 0], ashoka: [1.9, .22, 0],
  cashew: [1.45, .68, 0], badam: [1.65, .72, 0], peepal: [1.6, .69, 0],
  kapok: [1.35, .29, 0], semal: [1.42, .36, 0], bael: [1.2, .52, 0],
  palash: [1.36, .82, 0], rubber: [1.37, .4, 0],
  curry: [.52, .34, 5], amla: [.25, .34, 8], pungam: [.74, .55, 3],
  acacia: [.32, .32, 6], gulmohar: [.25, .38, 8], copperpod: [.35, .38, 6],
  jacaranda: [.28, .34, 7], babool: [.29, .36, 5], khejri: [.3, .32, 5],
};

function leafMaterial() {
  const material = patchWind(new THREE.MeshStandardMaterial({
    vertexColors: true, side: THREE.DoubleSide, roughness: 0.73,
  }), { leaf: true });
  const patch = material.onBeforeCompile;
  material.customProgramCacheKey = () => 'cinematic-leaf';
  material.onBeforeCompile = shader => {
    patch(shader);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 bladeUV;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nbladeUV = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 bladeUV;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        // Fade sub-pixel veins to prevent shimmer in full-tree views.
        float across = abs(bladeUV.x);
        float widthPx = fwidth(across);
        float midrib = 1.0 - smoothstep(0.012, 0.028 + widthPx, across);
        float line = (bladeUV.y - 0.17 * across * (1.25 - 0.5 * across)) * 9.0;
        float stepPx = fwidth(line);
        float vein = 1.0 - smoothstep(0.01, 0.036 + stepPx, abs(fract(line) - 0.5));
        diffuseColor.rgb *= 1.0 + 0.62 * midrib * (1.0 - smoothstep(0.04, 0.4, widthPx))
                          + 0.28 * vein * (1.0 - smoothstep(0.1, 0.5, stepPx));

      `);
  };
  return material;
}

export function cinematicLeaves(lod, p, seed = 1, eye = null) {
  const attrs = lod?.leaves?.attributes;
  const lf = p.leaf;
  if (!attrs?.position?.count || !attrs.wind || p.showLeaves === false) return null;
  const frond = lf.type === 'frond';
  const papaya = lf.shape === 'papaya', fern = lf.shape === 'fern';
  const fan = lf.shape === 'fan' || papaya, banana = lf.shape === 'banana';
  const conifer = lf.type === 'needle' || lf.type === 'scale';
  if (frond ? !(fan || fern || banana || lf.shape === 'palm') : !conifer && lf.type !== 'broad') return null;

  const [size, aspect, pairs] = shapes[lf.shape] ?? [1.45, 0.5, 0];
  const cards = lod.leafCount ?? attrs.position.count / 4;
  const stride = attrs.position.count / cards;
  if (!frond && stride !== 4 && stride !== 9) return null;
  const radial = ['kapok','semal'].includes(lf.shape) ? 7 : ['bael','palash','rubber'].includes(lf.shape) ? 3 : 0;
  // Full-detail fans have a petiole, centre and two 19-vertex rings.
  // Ferns have three vertices per row. Other fronds add five keel vertices.
  const rowStride = fern ? 3 : 8;
  if (frond && cards * (fan ? 43 : rowStride * 10) !== attrs.position.count) return null;
  const perCard = conifer ? 24 : papaya ? 7 : fan ? 44 : frond ? 66 : pairs ? 2 * pairs : radial || 2;
  const samples = Math.min(cards, Math.floor(MAX_BLADES / perCard));
  const capacity = samples * perCard;
  const maxV = capacity * ROWS * 3 + samples * 4;
  const positions = new Float32Array(maxV * 3), colors = new Float32Array(maxV * 3);
  const wind = new Float32Array(maxV * 4), uv = new Float32Array(maxV * 2);
  const indices = new Uint32Array((capacity * (ROWS - 1) * 4 + samples * 2) * 3);
  const baseSeed = hashSeed('cinematic', lf.shape, seed);
  const rng = makeRng(baseSeed);
  const select = makeRng(baseSeed);
  const tint = new THREE.Color(lf.color);
  const color = new THREE.Color(), w = new THREE.Vector4();
  let count = 0, used = 0;
  function vertex(v, x, t, shade, flutter, phase) {
    v.toArray(positions, count * 3);
    colors[count * 3] = Math.min(1, color.r * shade);
    colors[count * 3 + 1] = Math.min(1, color.g * shade);
    colors[count * 3 + 2] = Math.min(1, color.b * shade);
    uv[count * 2] = x; uv[count * 2 + 1] = t;
    wind[count * 4] = w.x; wind[count * 4 + 1] = w.y;
    wind[count * 4 + 2] = flutter; wind[count * 4 + 3] = phase;
    return count++;
  }
  function quad(a,b,c,d) {
    indices[used++] = a; indices[used++] = b; indices[used++] = c;
    indices[used++] = a; indices[used++] = c; indices[used++] = d;
  }
  const center = new V(), edge = new V(), cross = new V(), normal = new V();
  const exponent = ['cashew','badam'].includes(lf.shape) ? 1.5
    : ['peepal','palash'].includes(lf.shape) ? .62 : 1;
  function blade(origin, axis, side, length, width, sag) {
    const turn = rng.signed() * 0.48, phase = rng.next() * Math.PI * 2;
    const tone = rng.range(0.81, 1.24), fold = rng.range(0.09, 0.26);
    const curl = rng.signed() * 0.08;
    const strength = Math.min(length * 0.9, lod.flowerBounds ? .025 : .58);
    for (let k = 0; k < ROWS; k++) {
      const t = k / (ROWS - 1);
      center.copy(origin).addScaledVector(axis, t * length).addScaledVector(side, curl * length * t * t);
      center.y -= t * t * length * sag;
      cross.copy(side).applyAxisAngle(axis, turn * t);
      normal.crossVectors(cross, axis);
      const profile = lf.shape === 'poplar' ? Math.min(5*t, 1.25*(1-t))
        : Math.sin(Math.PI * t ** exponent) ** (frond ? 0.32 : 0.82);
      const r = 0.5 * width * (0.018 + profile);
      for (let s = -1; s <= 1; s++) {
        edge.copy(center).addScaledVector(cross, s * r).addScaledVector(normal, -Math.abs(s) * r * fold);
        const i = vertex(edge, s, t, tone * (0.78 + 0.32 * t), strength * t, phase);
        if (k && s > -1) quad(i-4, i-3, i, i-1);
      }
    }
  }

  const read = i => new V().fromBufferAttribute(attrs.position, i);
  function inherit(i) {
    w.fromBufferAttribute(attrs.wind, i);
    color.fromBufferAttribute(attrs.color, i).multiply(tint);
  }
  // Follow the banana blade's indexed triangles rather than drawing a
  // straight vein through the air between two curved edges. Each row
  // runs left → centre → right, with five more vertices for the keel.
  function bananaVein(card, sign, start) {
    const extent = rng.range(0.67, 0.9);
    for (let k = 0; k < ROWS; k++) {
      const t = k / (ROWS - 1);
      const y = start + 0.045 * t;
      const profile = Math.sin(Math.PI * (y - 0.12) / 0.88) ** 0.35;
      const x = t * extent * profile;
      const u = sign < 0 ? 1 - x : x;
      const strip = Math.floor(y * 9);
      const i = card * 80 + strip * 8 + (sign < 0 ? 0 : 1);
      const v = y * 9 - strip;
      const second = u + v > 1;
      const a = second ? i+9 : i;
      const b = i+1, c = i+8;
      const weights = new V(Math.abs(1-u-v), second ? 1-v : u, second ? 1-u : v);
      const at = (key, Type) => new Type().fromBufferAttribute(attrs[key], a).multiplyScalar(weights.x)
        .addScaledVector(new Type().fromBufferAttribute(attrs[key], b), weights.y)
        .addScaledVector(new Type().fromBufferAttribute(attrs[key], c), weights.z);
      w.copy(at('wind', THREE.Vector4));
      // Interpolate flutter as a phasor. Averaging angles would detach
      // the vein whenever neighbouring vertices straddle the 2π seam.
      let real = 0, imag = 0;
      for (const [id, factor] of [[a, weights.x], [b, weights.y], [c, weights.z]]) {
        const amplitude = factor * attrs.wind.getZ(id);
        const angle = attrs.wind.getW(id);
        real += amplitude * Math.cos(angle);
        imag += amplitude * Math.sin(angle);
      }
      const phase = Math.atan2(imag, real);
      w.z = Math.hypot(real, imag);
      const point = at('position', V).addScaledVector(at('normal', V).normalize(), lf.size * 0.0006);
      const along = read(c).sub(read(i)).normalize();
      const r = lf.size * (0.0015 - t * 0.001);
      const left = vertex(point.clone().addScaledVector(along, -r), -0.02, t, 1.3, w.z, phase);
      vertex(point.addScaledVector(along, r), 0.02, t, 1.3, w.z, phase);
      if (k) quad(left-2, left-1, left+1, left);
    }
  }
  for (let sample = 0; sample < samples; sample++) {
    // Stratification avoids concentrating the budget on one end of a tree.
    const start = Math.floor(sample * cards / samples);
    const end = Math.floor((sample + 1) * cards / samples);
    let card = start + Math.floor(select.next() * (end - start));
    // Reserve a quarter of the samples for the far side during turntables.
    // The rest favour nearby stems within disjoint ranges of the crown.
    if (eye && !frond && sample % 4 !== 3) {
      let closest = Infinity;
      for (let n = start; n < end; n++) {
        const i = n * stride;
        center.fromBufferAttribute(attrs.position, i).lerp(edge.fromBufferAttribute(attrs.position, i+1), .5);
        const distance = center.distanceToSquared(eye);
        if (distance < closest) { card = n; closest = distance; }
      }
    }
    rng.reset(hashSeed(baseSeed, card));
    if (fan) {
      const i = card * 43, origin = read(i + 4);
      inherit(i + 4);
      for (let j = 0; j < perCard; j++) {
        const u = (j + 0.5) * 18 / perCard;
        const v = i + 24 + Math.floor(u);
        const axis = read(v).lerp(read(v + 1), u % 1).sub(origin);
        const len = axis.length() * rng.range(0.93, 1.08);
        axis.normalize();
        const side = axis.clone().cross(new V().fromBufferAttribute(attrs.normal, i + 4)).normalize();
        blade(origin, axis, side, len * (papaya ? .82 : 1), len * (papaya ? .28 : .065), rng.range(0.06, 0.19));
      }
    } else if (banana) {
      inherit(card * 80 + 1);
      for (let j = 0; j < 33; j++) {
        for (const sign of [-1, 1]) bananaVein(card, sign, 0.145 + j * 0.024);
      }
    } else if (frond) {
      for (let j = 1; j <= 33; j++) {
        const u = j * 9 / 34;
        const i = card * stride + Math.floor(u) * rowStride + 1;
        const at = q => read(i + q).lerp(read(i + q + rowStride), u % 1);
        const origin = at(0), along = read(i + rowStride).sub(read(i)).normalize();
        inherit(i);
        w.lerp(new THREE.Vector4().fromBufferAttribute(attrs.wind, i+rowStride), u % 1);
        for (const sign of [-1, 1]) {
          const axis = at(sign).sub(origin);
          const len = axis.length() * Math.sin(Math.PI * j / 34) ** 0.5;
          axis.normalize().addScaledVector(along, rng.range(0.18, 0.4)).normalize();
          const side = along.clone().addScaledVector(axis, -axis.dot(along)).normalize();
          blade(origin, axis, side, len, lf.size * (fern ? .018 : .011), fern ? .09 : rng.range(0.24, 0.53));
        }
      }
    } else {
      const i = card * stride;
      inherit(i);
      const origin = read(i).lerp(read(i+1), 0.5);
      const side = read(i+1).sub(read(i)).normalize();
      const axis = read(i+2).lerp(read(i+3), 0.5).sub(origin).normalize();
      // Each petiole starts on the card's pinned stem and carries all
      // leaflets, so their bases and the petiole sway together.
      const stalk = lf.size * (conifer ? 2.8 : pairs ? (lf.shape === 'neem' ? 1.95 : 1.2) : radial ? 1.04 : 0.32);
      // Reserve each complete overlay shoot before emitting its vertices.
      // A card clear of a bloom can still have a long blade growing into it.
      if (lod.flowerBounds) {
        const span = stalk + lf.size * (conifer ? 1.9 : size*1.8);
        if (lod.flowerBounds.some(b=>origin.distanceToSquared(b.center)<(span+b.radius)**2)) continue;
      }
      const width = lf.size * 0.014;
      for (const t of [0, 1]) for (const sign of [-1, 1]) {
        const point = origin.clone().addScaledVector(axis, stalk * t).addScaledVector(side, sign * width * (1 - t * 0.6));
        vertex(point, sign * 0.01, t, 0.87, 0, 0);
      }
      quad(count-4, count-3, count-1, count-2);
      for (let j = 0; j < perCard; j++) {
        if (conifer) {
          // Spiral the needles around a real shoot. Cypress scales overlap
          // along the shoot and long pine needles open at a shallower angle.
          const t = (j + .5) / perCard;
          const scale = lf.type === 'scale';
          const long = ['pine','chir','casuarina'].includes(lf.shape);
          const around = side.clone().applyAxisAngle(axis, j * 2.39996 + rng.signed() * .18);
          const dir = axis.clone().addScaledVector(around, (scale ? .42 : long ? .63 : 1.4) * (1.2 - t*.55)).normalize();
          const across = around.cross(dir).normalize();
          const len = lf.size * (long ? 1.35 : scale ? .6 : .75) * rng.range(.76,1.1);
          blade(origin.clone().addScaledVector(axis, t*stalk), dir, across, len, lf.size * (scale ? .21 : .035), .04);
          continue;
        }
        const t = pairs ? 0.18 + 0.82 * Math.floor(j/2) / (pairs - 1) : 1;
        const angle = radial ? (j / (radial - 1) - .5) * 2.35 + rng.signed() * .06 : (j % 2 ? -1 : 1) * (pairs ? 1.28 - t * 0.39 : rng.range(0.3, 1.1));
        const dir = axis.clone().multiplyScalar(Math.cos(angle)).addScaledVector(side, Math.sin(angle));
        const across = side.clone().multiplyScalar(Math.cos(angle)).addScaledVector(axis, -Math.sin(angle));
        across.applyAxisAngle(dir, rng.signed() * 0.65);
        const len = lf.size * size * rng.range(0.84, 1.13);
        blade(origin.clone().addScaledVector(axis, t * stalk), dir, across, len, len * aspect, lf.droop * 0.55);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  for (const [name, values, n] of [['position', positions, 3], ['color', colors, 3], ['wind', wind, 4], ['uv', uv, 2]])
    geometry.setAttribute(name, new THREE.BufferAttribute(values.subarray(0, count * n), n));
  geometry.setIndex(new THREE.BufferAttribute(indices.subarray(0, used), 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  const material = leafMaterial();
  return { geometry, material, dispose() { geometry.dispose(); material.dispose(); } };
}
