// Bark albedo stays in the physically plausible band under PBR lighting
import test from 'node:test';
import assert from 'node:assert/strict';
import { installCanvasShim } from '../cli/canvas2d.mjs';
installCanvasShim();
const { barkTextures, barkLinearMean } = await import('../src/textures.js');
const { SPECIES } = await import('../src/species.js');

test('bark albedo averages at least ~0.09 linear for every species', () => {
  const dark = [];
  for (const [n, p] of Object.entries(SPECIES)) {
    const m = barkLinearMean(barkTextures(p.bark.style, p.bark.tint, p.bark.depth, 64).colorData);
    if (m < 0.09) dark.push(`${n} ${m.toFixed(3)}`);
  }
  assert.deepEqual(dark, []);
});
