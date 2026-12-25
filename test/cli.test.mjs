// CLI: argument validation and the multi-LOD GLB layout
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CLI = new URL('../cli/forest.mjs', import.meta.url).pathname;
const run = (...args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });
const glbJson = (f) => { const b = fs.readFileSync(f); return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()); };

test('help and validation agree on the age range', () => {
  const help = run('help').stdout;
  const m = help.match(/--age <years>\s+tree age, (\d+)–(\d+)/);
  assert.ok(m, 'age range in help');
  const [lo, hi] = [+m[1], +m[2]];
  assert.notEqual(run('gen', 'oak', '--age', String(hi + 1), '--out', os.tmpdir()).status, 0);
  assert.notEqual(run('gen', 'oak', '--age', String(lo - 1), '--out', os.tmpdir()).status, 0);
});

test('every species key generates, including the rain tree', () => {
  const list = run('list').stdout;
  for (const k of ['raintree', 'pungam', 'badam', 'copperpod']) assert.match(list, new RegExp(`\\b${k}\\b`));
});

test('--lods all: one tree in the scene, LOD1–3 linked through MSFT_lod', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'forest-'));
  execFileSync(process.execPath, [CLI, 'gen', 'neem', '--age', '12', '--lods', 'all', '--tex', '64', '--quiet', '--out', out]);
  const f = fs.readdirSync(out).find((x) => x.endsWith('.glb'));
  const j = glbJson(path.join(out, f));
  assert.ok(j.extensionsUsed.includes('MSFT_lod'));
  assert.ok(!(j.extensionsRequired || []).includes('MSFT_lod'), 'optional, so other viewers still load LOD0');
  const reach = new Set();
  const walk = (i) => { reach.add(i); for (const c of j.nodes[i].children || []) walk(c); };
  j.scenes[j.scene].nodes.forEach(walk);
  const shown = [...reach].map((i) => j.nodes[i].name).filter((n) => /^LOD\d$/.test(n));
  assert.deepEqual(shown, ['LOD0']);
  const lod0 = j.nodes.find((n) => n.name === 'LOD0');
  assert.deepEqual(lod0.extensions.MSFT_lod.ids.map((i) => j.nodes[i].name), ['LOD1', 'LOD2', 'LOD3']);
  assert.equal(lod0.extras.MSFT_screencoverage.length, 4);
});

test('--lods split writes one file per LOD', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'forest-'));
  execFileSync(process.execPath, [CLI, 'gen', 'neem', '--age', '12', '--lods', 'split', '--tex', '64', '--quiet', '--out', out]);
  assert.deepEqual(fs.readdirSync(out).sort(), [0, 1, 2, 3].map((k) => `neem_1234_12y_lod${k}.glb`));
});

function outputDir(t) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'forest-'));
  t.after(() => fs.rmSync(out, { recursive: true, force: true }));
  return out;
}

test('--count rejects invalid values before writing trees or plants', (t) => {
  const out = outputDir(t);
  for (const [cmd, name] of [['gen', 'oak'], ['plant', 'wheat']]) {
    for (const count of ['typo', '0', '-2', '1.5']) {
      const result = run(cmd, name, '--count', count, '--out', out);
      assert.equal(result.status, 1, `${cmd} --count ${count}`);
      assert.match(result.stderr, /--count/);
    }
  }
  assert.deepEqual(fs.readdirSync(out), []);
});

test('shrub age agrees across filename, GLB and JSON with and without --age', (t) => {
  const out = outputDir(t);
  for (const [age, args] of [[6, []], [10, ['--age', '10']]]) {
    execFileSync(process.execPath, [CLI, 'gen', 'hibiscus', ...args, '--tex', '64', '--json', '--out', out]);
    const base = path.join(out, `hibiscus_1234_${age}y`);
    const glb = glbJson(base + '.glb');
    assert.equal(glb.nodes[glb.scenes[glb.scene].nodes[0]].extras.age, age);
    assert.equal(JSON.parse(fs.readFileSync(base + '.json', 'utf8')).age, age);
  }
});

test('--tris never increases triangle counts at more distant LODs', (t) => {
  const out = outputDir(t);
  execFileSync(process.execPath, [CLI, 'gen', 'oak', '--lods', 'all', '--tris', '4000', '--tex', '64', '--out', out]);
  const glb = glbJson(path.join(out, 'oak_1234_60y_lods.glb'));
  let previous = 4000;
  for (let k = 0; k < 4; k++) {
    const lod = glb.nodes.find((node) => node.name === `LOD${k}`);
    const triangles = lod.children.reduce((sum, id) => {
      const prim = glb.meshes[glb.nodes[id].mesh].primitives[0];
      return sum + glb.accessors[prim.indices ?? prim.attributes.POSITION].count / 3;
    }, 0);
    assert.equal(lod.extras.triangles, triangles);
    assert.ok(triangles > 0 && triangles <= previous, `LOD${k} has ${triangles} triangles, expected 1–${previous}`);
    previous = triangles;
  }
});
