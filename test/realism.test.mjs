import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { referenceOutlines } from '../src/reference-outlines.js';
import { referenceProfile, modelProfile, overlap } from '../src/silhouette.js';
import { speciesDefaults } from '../src/species.js';
import { growTree } from '../src/growth.js';
import { meshTree, detailFromQuality } from '../src/mesher.js';

test('mask comparison aligns base, scales by height and preserves width', () => {
  const data = new Uint8Array(8*8*4);
  assert.equal(modelProfile(data,8),null);
  for (let y=1;y<5;y++) for (let x=2;x<6;x++) data[(y*8+x)*4+3]=255;
  const shape = modelProfile(data,8);
  const rect = [[.1,.2],[.6,.2],[.6,.7],[.1,.7]];
  assert.ok(Math.abs(overlap(referenceProfile(rect,1),shape)-100)<1e-6);
  assert.ok(Math.abs(overlap(referenceProfile(rect,2),shape)-50)<1e-6);
  assert.equal(overlap(referenceProfile([],1),shape),null);
  assert.equal(referenceProfile([[0,0],[1,0],[.3,0]],1),null);
});

test('all reference photos have credits and six have usable outlines', () => {
  const dir = new URL('../public/references/',import.meta.url);
  const refs = JSON.parse(readFileSync(new URL('manifest.json',dir)));
  assert.equal(Object.keys(refs).length,10);
  for (const [name,ref] of Object.entries(refs)) {
    assert.equal(speciesDefaults(name).name,name);
    assert.ok(ref.author && ref.title && ref.license);
    assert.match(ref.source,/^https:/);
    assert.match(ref.licenseUrl,/^https:/);
    assert.equal(readFileSync(new URL(ref.file,dir)).readUInt16BE(0),0xffd8);
  }
  assert.equal(Object.keys(referenceOutlines).length,6);
  for (const [name,points] of Object.entries(referenceOutlines)) {
    assert.ok(refs[name] && referenceProfile(points,1));
  }
});

test('portrait bark and stem joints are opt-in and finite', () => {
  for (const key of ['neem','coconut','bamboo']) {
    const p = speciesDefaults(key);
    const sk = growTree(p,30,567);
    const wood = cinematic => meshTree(sk,p,detailFromQuality(1),{seed:567, cinematic}).branches;
    const plain = wood(false), detail = wood(true);
    for (const attr of Object.values(detail.attributes)) assert.ok(attr.array.every(Number.isFinite),key);
    if (key==='neem') assert.notDeepEqual(detail.attributes.position.array,plain.attributes.position.array);
    else assert.ok(detail.index.count>plain.index.count,key);
  }
});
