// Regenerate the LOD0 golden hashes after an intended change to full-detail
// meshes:  npm run test:golden   (then review the diff and commit it)
// The growth simulation is chaotic enough that last-bit differences in
// Math.* between CPU architectures grow different trees, so there is one
// file per architecture (x64 for CI, arm64 for Apple Silicon). Run it on
// both when you can; a missing file makes the hash test skip, not fail.
import fs from 'node:fs';
import { SPECIES_LIST, lod, meshHash, AGE, SEED } from './helpers.mjs';
const out = { age: AGE, seed: SEED, hashes: {} };
for (const n of SPECIES_LIST) out.hashes[n] = meshHash(lod(n, 0));
fs.writeFileSync(new URL(`./golden/lod0-${process.arch}.json`, import.meta.url), JSON.stringify(out, null, 2) + '\n');
console.log(`wrote ${SPECIES_LIST.length} LOD0 hashes for ${process.arch}`);
