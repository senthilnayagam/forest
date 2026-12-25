import { Vector3 } from 'three';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { referenceOutlines } from '../src/reference-outlines.js';
import { referenceProfile, modelProfile, overlap } from '../src/silhouette.js';
import { SPECIES_LIST, speciesDefaults } from '../src/species.js';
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

test('every preset has a credited reference, thumbnail and botanical label', () => {
  const dir = new URL('../public/references/',import.meta.url);
  const refs = JSON.parse(readFileSync(new URL('manifest.json',dir)));
  assert.deepEqual(Object.keys(refs).sort(), [...SPECIES_LIST].sort());
  for (const [name,ref] of Object.entries(refs)) {
    assert.equal(speciesDefaults(name).name,name);
    assert.ok(ref.author && ref.title && ref.license && ref.taxon);
    assert.match(ref.source,/^https:/);
    assert.match(ref.licenseUrl,/^https:/);
    for (const prefix of ['', 'thumbs/']) {
      assert.equal(readFileSync(new URL(prefix+ref.file,dir)).readUInt16BE(0),0xffd8,name);
    }
  }
  assert.ok(Object.keys(referenceOutlines).length >= 22);
  for (const [name,points] of Object.entries(referenceOutlines)) {
    assert.ok(refs[name] && referenceProfile(points,1),name);
    assert.ok(points.flat().every(v=>v>=0 && v<=1),name);
  }
});

test('close-up bark and stem joints are finite and more detailed than distant wood', () => {
  for (const key of ['neem','coconut','bamboo']) {
    const p = speciesDefaults(key);
    const sk = growTree(p,30,567);
    const wood = high => meshTree(sk,p,detailFromQuality(high ? 1 : .7),{seed:567}).branches;
    const plain = wood(false), detail = wood(true);
    for (const attr of Object.values(detail.attributes)) assert.ok(attr.array.every(Number.isFinite),key);
    if (key==='neem') assert.notDeepEqual(detail.attributes.position.array,plain.attributes.position.array);
    else assert.ok(detail.index.count>plain.index.count,key);
  }
});

test('banyan portrait shows the exterior of a rounded bole with or without cinematic roots', () => {
  const p = speciesDefaults('banyan');
  for (const cinematic of [false,true]) {
    const sk = growTree({...p,banyanColumns:cinematic},45,1234);
    const g = meshTree(sk,p,detailFromQuality(1),{cinematic,seed:1234}).branches;
    const pos = g.attributes.position;
    const point = i => new Vector3().fromBufferAttribute(pos,i);
    // At the base the first ring must wind outwards, and no ridge should
    // extend several trunk radii into the foreground.
    for (let j = 0; j < 96; j++) {
      const [a,b,c] = Array.from(g.index.array.slice(j*6,j*6+3),point);
      const radial = new Vector3(a.x,0,a.z);
      assert.ok(radial.length() < sk.radius[0]*2);
      assert.ok(b.sub(a).cross(c.sub(a)).dot(radial)>0);
    }
  }
});

test('banyan root bundles attach to existing wood and reach below soil', () => {
  const p = speciesDefaults('banyan');
  for (const seed of [1,1234,772]) {
    const base = growTree({...p},45,seed);
    const sk = growTree({...p,banyanColumns:true},45,seed);
    assert.deepEqual(sk.pos.subarray(0,base.pos.length),base.pos);
    let grounded = 0;
    for (let i=base.count;i<sk.count;i++) {
      assert.ok(sk.parent[i] >= 0 && sk.parent[i] < i);
      assert.ok(sk.radius[i] > 0 && sk.hasBud[i] === 0);
      if (!sk.childCount[i] && sk.pos[3*i+1]<0) grounded++;
    }
    assert.ok(grounded>=5);
  }
});

test('all preset trunk bases face outwards in both close and distant meshes', async () => {
  const { SPECIES_LIST } = await import('../src/species.js');
  const { tree } = await import('./helpers.mjs');
  const pa = new Vector3(), pb = new Vector3(), pc = new Vector3(), normal = new Vector3();
  for (const name of SPECIES_LIST) {
    const { sk,p } = tree(name);
    for (const quality of [1,.4]) {
      const opts = {seed:1};
      const detail = detailFromQuality(quality);
      const m = meshTree(sk,p,detail,opts);
      const {index, attributes:{position,normal:n}} = m.branches;
      assert.equal(index.count/3,m.branchTris,name);
      const estimate = meshTree(sk,p,detail,{...opts,countOnly:true});
      assert.equal(estimate.branchTris,m.branchTris,name);
      const [a,b,c] = index.array;
      pa.fromBufferAttribute(position,a);
      pb.fromBufferAttribute(position,b);
      pc.fromBufferAttribute(position,c);
      normal.fromBufferAttribute(n,a);
      assert.ok(pb.sub(pa).cross(pc.sub(pa)).dot(normal)>0, name+' q='+quality);
    }
  }
});

test('Lab pairs each selectable outline with its photo and defaults to a scored view', async () => {
  const { referencesFor } = await import('../src/reference-outlines.js');
  const photos = JSON.parse(readFileSync(new URL('../public/references/manifest.json',import.meta.url)));
  const gallery = JSON.parse(readFileSync(new URL('../reference-outlines/manifest.json',import.meta.url)));
  const storage = new Set();
  let scored = 0, presets = 0;
  for (const key of SPECIES_LIST) {
    const refs = referencesFor(key,photos[key],gallery);
    assert.equal(refs.some(r=>!!r.points),!!refs[0].points,key);
    if (refs[0].points) presets++;
    assert.equal(new Set(refs.map(r=>r.id)).size,refs.length);
    for (const ref of refs) {
      assert.ok(!storage.has(ref.storage));
      storage.add(ref.storage);
      if (!ref.points) continue;
      scored++;
      if (ref.id==='original') continue;
      assert.equal(ref.taxon,photos[key].taxon);
      assert.ok(ref.author && ref.licenseUrl && ref.source);
      assert.equal(readFileSync(new URL('../'+ref.src,import.meta.url)).readUInt16BE(0),0xffd8);
      const profile = referenceProfile(ref.points,ref.width/ref.height);
      assert.ok(Math.abs(overlap(profile,profile)-100)<1e-6);
    }
  }
  assert.equal(scored,71);
  assert.equal(presets,42);
});
