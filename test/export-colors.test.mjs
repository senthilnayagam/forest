import assert from 'node:assert/strict';
import test from 'node:test';
import { Float32BufferAttribute } from 'three';
import { GLBWriter } from '../cli/glb.mjs';
import { clampExportColors } from '../src/export-colors.js';
import { lod } from './helpers.mjs';

test('export color clamping handles missing attributes and all RGBA channels', () => {
  clampExportColors(undefined);
  const color = new Float32BufferAttribute([-0.1, 0.5, 1.2, 1.1], 4);
  clampExportColors(color);
  assert.deepEqual([...color.array], [0, 0.5, 1, 1]);
});

test('GLB leaf colors stay in range without modifying the live oak geometry', () => {
  const { leaves } = lod('oak', 0);
  const original = leaves.attributes.color.array.slice();
  const writer = new GLBWriter();
  const mesh = writer.mesh('leaves', leaves, writer.material({}));
  const buf = writer.toBuffer([writer.node({ mesh })]);
  const jsonEnd = 20 + buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, jsonEnd).toString());
  const index = json.meshes[mesh].primitives[0].attributes.COLOR_0;
  const accessor = json.accessors[index];
  const view = json.bufferViews[accessor.bufferView];
  const offset = buf.byteOffset + jsonEnd + 8 + view.byteOffset + (accessor.byteOffset || 0);
  const exported = new Float32Array(buf.buffer, offset, accessor.count * 3);
  assert.deepEqual(exported, original.map((v) => Math.max(0, Math.min(1, v))));
  assert.deepEqual(leaves.attributes.color.array, original);
});
