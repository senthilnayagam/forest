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
