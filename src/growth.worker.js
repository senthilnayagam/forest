import { growTree } from './growth.js';

self.onmessage = (e) => {
  const { id, p, age, seed } = e.data;
  const t0 = performance.now();
  const sk = growTree(p, age, seed);
  sk.ms = performance.now() - t0;
  const transfer = [sk.pos, sk.dir, sk.parent, sk.order, sk.birth, sk.apical, sk.radius, sk.light, sk.hasBud, sk.childCount].map((a) => a.buffer);
  self.postMessage({ id, sk }, transfer);
};
