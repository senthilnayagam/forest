import test from 'node:test';
import assert from 'node:assert/strict';
import { installCanvasShim } from '../cli/canvas2d.mjs';
import { barkTextures, leafAtlas } from '../src/textures.js';
import { SHRUBS } from '../src/plants.js';
import { SPECIES } from '../src/species.js';

installCanvasShim();

test('furrowed bark wraps without a horizontal colour seam', () => {
  const n = 256;
  for (const style of ['olive', 'mango', 'neem', 'raintree']) {
    const data = barkTextures(style, '#ffffff', 1, n).colorData;
    // Compare the wrap discontinuity to normal variation between adjacent rows.
    let wrap = 0, total = 0;
    for (let y = 0; y < n; y++) {
      const prev = (y + n - 1) % n;
      for (let x = 0; x < n; x++) {
        const delta = Math.abs(data[4 * (y * n + x)] - data[4 * (prev * n + x)]);
        if (y === 0) wrap += delta;
        total += delta;
      }
    }
    assert.ok(total > 0 && wrap < 2 * total / n, style);
  }
});

test('needle and compound sprays vary across the atlas and keep transparent tips', () => {
  const n = 256, side = n / 2;
  for (const name of ['pine', 'spruce', 'raintree', 'gulmohar', 'copperpod']) {
    const leaf = SPECIES[name].leaf;
    const data = leafAtlas(leaf, leaf.color, null, n).canvas.rgba();
    const masks = new Set();
    for (let cell = 0; cell < 4; cell++) {
      const start = (cell % 2) * side + Math.floor(cell / 2) * n * side;
      const mask = Buffer.alloc(side * side);
      for (let y = 0; y < side; y++) for (let x = 0; x < side; x++)
        mask[y * side + x] = data[4 * (start + y * n + x) + 3];
      assert.ok(mask.some(a => a > 0), name);
      assert.ok(mask.subarray(0, side).every(a => a === 0), name);
      masks.add(mask.toString('base64'));
    }
    assert.equal(masks.size, 4, name);
  }
});

test('flowering trees and shrubs use the same leaf-only texture in bloom',()=>{
  for (const preset of [...Object.values(SPECIES),...Object.values(SHRUBS).map(s=>s.over)]) {
    const {leaf}=preset;
    const foliage=leafAtlas(leaf,leaf.color,null,128);
    const inBloom=leafAtlas(leaf,leaf.color,leaf.flowers||leaf.blossom||'#ff0099',128);
    assert.deepEqual(inBloom.canvas.rgba(),foliage.canvas.rgba(),leaf.shape);
  }
});
