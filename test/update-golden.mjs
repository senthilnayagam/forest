// Regenerate test/golden/lod0.json after an intended change to full-detail
// meshes:  npm run test:golden   (then review the diff and commit it)
import fs from 'node:fs';
import { SPECIES_LIST, lod, meshHash, AGE, SEED } from './helpers.mjs';
const out = { age: AGE, seed: SEED, hashes: {} };
for (const n of SPECIES_LIST) out.hashes[n] = meshHash(lod(n, 0));
fs.writeFileSync(new URL('./golden/lod0.json', import.meta.url), JSON.stringify(out, null, 2) + '\n');
console.log(`wrote ${SPECIES_LIST.length} LOD0 hashes`);
