import test from 'node:test';
import assert from 'node:assert/strict';
import { createTreeUpdates, exportLevels } from '../src/tree-editor.js';

function setup(hasSkeleton = true) {
  const applied = [], jobs = [];
  const updates = createTreeUpdates({
    grow: () => new Promise(resolve => jobs.push(resolve)),
    apply(sk, frame) {
      assert.equal(updates.busy, false, 'detail pass can now be scheduled');
      applied.push([sk, frame]);
    },
    invalidate() {},
    hasSkeleton: () => hasSkeleton,
  });
  return { updates, jobs, applied };
}

test('mesh-only regeneration grows a tree when no skeleton is available', async () => {
  const { updates, jobs, applied } = setup(false);
  const first = updates.regenerate({ remeshOnly: true });
  jobs[0]('first tree');
  await first;
  assert.deepEqual(applied, [['first tree', false]]);
});

test('a mesh edit preserves pending growth when exporting immediately', async () => {
  const { updates, jobs, applied } = setup();
  updates.regrow();
  updates.remesh();
  const exportReady = updates.flush();
  assert.equal(jobs.length, 1);
  jobs[0]('new tree');
  await exportReady;
  assert.deepEqual(applied, [['new tree', false]]);
});

test('mesh edits reuse in-flight growth without losing framing', async () => {
  const { updates, jobs, applied } = setup();
  const growth = updates.regenerate({ frame: true });
  updates.remesh();
  const mesh = updates.regenerate({ remeshOnly: true });
  jobs[0]('new species');
  await Promise.all([growth, mesh]);
  assert.deepEqual(applied, [['new species', true]]);
  updates.remesh();
  await updates.flush();
  assert.equal(jobs.length, 1);
  assert.deepEqual(applied[1], [null, false]);
});

test('a newer growth edit invalidates stale results even before its timer fires', async () => {
  const { updates, jobs, applied } = setup();
  const growth = updates.regenerate();
  updates.regrow();
  jobs[0]('stale');
  await growth;
  assert.deepEqual(applied, []);
  const latest = updates.flush();
  jobs[1]('current');
  await latest;
  assert.deepEqual(applied, [['current', false]]);
});

test('shown GLB geometry and metadata use the same explicit or automatic level', () => {
  const lods = ['full', 'medium', 'low', 'far'];
  for (const [i, lod] of lods.entries()) {
    assert.deepEqual(exportLevels(lods, false, 'LOD ' + i), [[lod, i]]);
    assert.deepEqual(exportLevels(lods, false, 'Auto LOD', i), [[lod, i]]);
  }
  assert.deepEqual(exportLevels(lods, false, 'Auto LOD', 4), [['full', 0]]);
  assert.deepEqual(exportLevels(lods, false, 'Impostor'), [['full', 0]]);
  assert.deepEqual(exportLevels(lods, true, 'LOD 3'), lods.map((lod, i) => [lod, i]));
});
