import { addFlowers, flowerView, flowerMaterial } from './flowers.js';
import { finish } from './finish.js';
import { surface, scanned, barkWeight } from './surfaces.js';
import { fruitView } from './hanging-fruit.js';
import { poseTree } from './tree-physics.js';
import * as T from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Environment } from './environment.js';
import { growTree } from './growth.js';
import { meshTree, detailFromQuality } from './mesher.js';
import { fruitSkin, barkTextures, leafAtlas, trimPortraitTextures } from './textures.js';
import { patchWind, windDepthMaterial, windUniforms } from './wind.js';
import { createForestFloor } from './forest-floor.js';
import { cinematicLeaves } from './cinematic-leaves.js';
import { appearance, fallingLeaves } from './seasonal-foliage.js';
import { modelProfile } from './silhouette.js';

const V = T.Vector3;
const lightSettings = {
  Daylight: [8.8, 'clear', -87],
  'Golden hour': [17.2, 'clear', 17],
  Overcast: [11, 'overcast', -60],
};

// The darker furrows hold water and stay rougher than exposed bark plates.
function roughnessTexture({colorData, size}) {
  const data = new Uint8Array(colorData.length);
  for (let i = 0; i < data.length; i += 4) {
    data[i + 1] = 255 - Math.round(0.29 * colorData[i + 1]);
    data[i + 3] = 255;
  }
  const tex = new T.DataTexture(data, size, size);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function portrait(canvas) {
  const renderer = new T.WebGLRenderer({canvas, antialias:true, alpha:true, preserveDrawingBuffer:true});
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(37,1,0.02,10000);
  const env = new Environment(renderer, scene);
  env.ground.visible = false;
  const controls = new OrbitControls(camera, canvas);
  controls.maxPolarAngle = Math.PI * 0.515;
  controls.autoRotateSpeed = 1.35;
  let tree, floor, bounds, sk, config, bark, banyan, species, crown, view = 'Front', dirty = true;
  let refreshLeaves, drifting, fruitShot, flowerShot;
  let last = performance.now();
  const sun = env.sun;
  sun.shadow.normalBias = 0.012;
  sun.shadow.bias = -0.00014;
  sun.shadow.radius = 2;
  const update = () => { dirty = true; };
  const render = finish(renderer,scene,env,update);
  controls.addEventListener('change', update);
  controls.addEventListener('end', () => refreshLeaves?.());

  function draw(dt = 0) {
    const {x,z} = camera.position;
    if (floor?.visible && Math.max(Math.abs(x),Math.abs(z))<500) {
      camera.position.y = Math.max(floor.elevation(x,z)+.05,camera.position.y);
    }
    camera.updateMatrixWorld();
    env.update(camera, dt);
    render(camera, config);
    dirty = false;
  }
  renderer.setAnimationLoop(now => {
    const dt = Math.min(.05, Math.max(0, (now-last)/1000));
    last = now;
    if (!tree) return;
    if (config.wind) {
      windUniforms.uTime.value += dt;
      windUniforms.uWind.value = .46 * T.MathUtils.smoothstep(controls.getDistance(),0,1.8);
    }
    if (controls.autoRotate) controls.update(dt);
    if (drifting?.mesh.visible) { drifting.advance(dt,config.wind); dirty = true; }
    if (dirty || config.wind || controls.autoRotate || env.envDirty) draw(dt);
  });

  function look(settings) {
    config = settings;
    scanned.value = config.scans;
    const [hours,weather,azOffset] = lightSettings[config.light];
    if (env.hours !== hours || env.weatherName !== weather || env.azOffset !== azOffset) {
      env.setConditions({hours, weather, azOffset});
      // Keep atmospheric perspective on the hills without veiling the crown.
      env.fog.density = weather === 'clear' ? .0026 : .0045;
      env.envTimer = 0;
      env.placeShadow();
    }
    renderer.toneMappingExposure = config.exposure;
    windUniforms.uWind.value = config.wind ? .46 : 0;
    if (drifting) drifting.mesh.visible = config.leafFall;
    if (floor) floor.visible = config.floor;
    if (bark) {
      bark.roughness = .97 - .61 * config.wetness;
      bark.color.setScalar(1 - config.wetness * .36);
      bark.normalScale.setScalar(config.relief);
    }
    update();
  }

  function frame(name = view) {
    view = name;
    if (!bounds) return;
    const centre = bounds.getCenter(new V()), size = bounds.getSize(new V());
    const side = view === 'Side';
    const dir = side ? new V(1,-.11,0) : new V(0,-.11,1);
    const fit = Math.max(size.y, (side ? size.z : size.x) / camera.aspect);
    let d = 0.62 * fit / Math.tan(T.MathUtils.degToRad(camera.fov/2)) + (side ? size.x : size.z) * .22;
    const shot = view === 'Flowers' ? flowerShot : view === 'Fruit' ? fruitShot : null;
    if (shot) {
      centre.copy(shot.center);
      dir.copy(shot.direction);
      d = shot.distance;
    } else if (view === 'Crown') {
      centre.y = bounds.max.y * .78;
      dir.set(.32,.38,1);
      d = Math.max(size.z * .68, size.y * .21, .8);
      if (crown && (sk.palm || ['cypress','eucalyptus','badam','bamboo'].includes(species))) {
        const span = crown.getSize(new V());
        crown.getCenter(centre);
        d = Math.max(span.z*.94,span.x*.82/camera.aspect,span.y*.65,.45);
        if (species === 'cypress') { centre.y += span.y*.34; d = Math.max(span.z*1.55,span.y*.38); }
      }
    } else if (view === 'Trunk') {
      const y = Math.min(sk.height * .15, .84);
      centre.set(0,y,0);
      if (sk.palm) {
        const i = Math.max(0, Math.round(y / sk.height * sk.count) - 1);
        centre.fromArray(sk.pos, 3*i);
      }
      dir.set(.42,.13,1);
      d = Math.max(sk.radius[0]*7, Math.min(sk.height*.43,3.3),1);
      if (sk.palm && species !== 'fern') {
        d = Math.min(d, Math.max(1.45,sk.radius[0]*13));
        centre.y = Math.min(centre.y,d*.2);
      }
      if (species === 'fern') {
        centre.y = .23;
        d = 1.85;
        dir.set(.42,.18,1);
      }
      if (banyan) {
        centre.y = Math.min(sk.height * .23, Math.max(1.35,sk.radius[0]*2.65));
        d = Math.max(centre.y*5.25, sk.radius[0]*9 / camera.aspect);
        dir.set(.6,.045,1);
      }
    }
    controls.maxPolarAngle=shot?.palm ? Math.PI*.70 : Math.PI*.515;
    controls.target.copy(centre);
    camera.position.copy(centre).addScaledVector(dir.normalize(), d);
    controls.minDistance = .05;
    controls.maxDistance = Math.max(250,d*3);
    controls.update();
    refreshLeaves?.();
    update();
  }
  function resize() {
    const {clientWidth:w,clientHeight:h} = canvas.parentElement;
    if (!w || !h) return;
    camera.aspect = w/h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(devicePixelRatio,2));
    renderer.setSize(w,h,false);
    frame();
  }
  new ResizeObserver(resize).observe(canvas.parentElement);
  resize();

  // Render the tree alone from a fixed front elevation. A transparent
  // background and alpha-tested cards retain the actual foliage silhouette.
  const size = 384, mask = new T.WebGLRenderTarget(size,size);
  const pixels = new Uint8Array(size*size*4);
  function profile() {
    const half = 1.04 * Math.max(bounds.max.y/2, Math.abs(bounds.min.x), Math.abs(bounds.max.x));
    const front = new T.OrthographicCamera(-half,half,half*2,0,.01,half*8);
    front.position.set(0,0,half*4);
    const wind = windUniforms.uWind.value;
    const shadows = renderer.shadowMap.enabled;
    const visible = scene.children.filter(c => c.visible && c !== tree && !c.isLight);
    try {
      visible.forEach(c => c.visible = false);
      renderer.shadowMap.enabled = false;
      windUniforms.uWind.value = 0;
      renderer.setRenderTarget(mask);
      renderer.render(scene,front);
      renderer.readRenderTargetPixels(mask,0,0,size,size,pixels);
      return modelProfile(pixels,size);
    } finally {
      renderer.setRenderTarget(null);
      windUniforms.uWind.value = wind;
      renderer.shadowMap.enabled = shadows;
      visible.forEach(c => c.visible = true);
    }
  }

  function build(base, settings) {
    const {p, meshSeason, fall, sheds, litter} = appearance(base, settings);
    const {seed,age,cinema} = settings;
    species = p.name;
    banyan = p.name === 'banyan';
    const rest = growTree({...structuredClone(base), banyanColumns:banyan && cinema}, age, seed);
    const next = poseTree(rest,p,{seed,season:meshSeason});
    const lod = meshTree(next, p, detailFromQuality(1), {seed, season:meshSeason, cinematic:cinema, foldLeaves:true});
    addFlowers(lod,p,seed);
    refreshLeaves = null;
    const maps = barkTextures(p.bark.style,p.bark.tint,p.bark.depth,cinema ? 1024 : 512);
    const atlas = leafAtlas(p.leaf, p.leaf.color, p.leaf.blossom, cinema ? 2048 : 1024);
    const group = new T.Group();
    function add(name,geo,mat) {
      if (!geo?.attributes.position?.count) { geo?.dispose(); mat.dispose(); return; }
      const m = new T.Mesh(geo,mat);
      m.name = name;
      m.customDepthMaterial = windDepthMaterial(mat.map);
      m.castShadow = m.receiveShadow = true;
      group.add(m);
      return m;
    }
    const wood = patchWind(new T.MeshStandardMaterial({
      map:maps.map, normalMap:maps.normalMap, roughnessMap:cinema ? roughnessTexture(maps) : null,
      vertexColors:true, envMapIntensity:.42,
    }));
    surface(wood,false,update).value = barkWeight(p);
    add('bark',lod.branches,wood);
    add('leaves',lod.leaves,patchWind(new T.MeshStandardMaterial({
      map:atlas.map, normalMap:atlas.normalMap, vertexColors:true, roughness:.69, alphaTest:.48, side:T.DoubleSide, envMapIntensity:.48,
    }),{leaf:true}));
    if (lod.flowers) add("flowers",lod.flowers,flowerMaterial());
    const skin = fruitSkin(p.name);
    add('fruit',lod.fruit,patchWind(new T.MeshStandardMaterial({
      vertexColors:true,roughness:skin ? .52 : .65,map:skin,
    })));

    const ground = createForestFloor({height:next.height,radius:next.extent,trunkRadius:next.radius[0],seed,species:p.name,bark:maps,litter});
    surface(ground.getObjectByName('Soil').material,true,update);
    const roots = ground.getObjectByName('Surface roots');
    if (roots) surface(roots.material,false,update).value = barkWeight(p);
    if (tree) {
      scene.remove(tree, floor);
      floor.dispose();
      bark.roughnessMap?.dispose();
      for (const m of tree.children) {
        m.geometry.dispose(); m.material.dispose(); m.customDepthMaterial.dispose();
      }
    }
    trimPortraitTextures(maps,atlas);
    sk = next; tree = group; floor = ground; bark = wood;
    scene.add(tree,floor);
    drifting?.dispose();
    drifting = fall ? fallingLeaves(lod,seed,sheds,p.leaf.size) : null;
    if (drifting) scene.add(drifting.mesh);
    crown = lod.leaves?.attributes.position?.count ? new T.Box3().setFromBufferAttribute(lod.leaves.attributes.position) : null;
    bounds = new T.Box3().setFromObject(tree);
    bounds.min.y = 0;
    windUniforms.uTreeH.value = sk.height;
    env.fitShadow(bounds.getCenter(new V()),bounds.getSize(new V()).length()*.56);
    look(settings);
    flowerShot = flowerView(lod,p,env.sunDir,camera);
    if (!flowerShot && view==='Flowers') view='Front';
    fruitShot = fruitView(lod,env.sunDir,camera);
    if (!fruitShot && view==='Fruit') view='Front';
    frame();
    if (cinema) {
      const detail = cinematicLeaves(lod, p, seed, camera.position);
      if (detail) {
        const overlay = add('cinematic_leaves',detail.geometry, detail.material);
        const eye = camera.position.clone();
        if (p.leaf.type !== 'frond') refreshLeaves = () => {
          if (eye.distanceTo(camera.position) < sk.height * .05) return;
          eye.copy(camera.position);
          const replacement = cinematicLeaves(lod, p, seed, eye);
          overlay.geometry.dispose();
          overlay.geometry = replacement.geometry;
          replacement.material.dispose();
          update();
        };
      }
    }
    const shape = profile();
    const triangles = tree.children.reduce((n,m)=>n+(m.geometry.index?.count ?? m.geometry.attributes.position.count)/3,0);
    return {height:bounds.max.y, triangles, shape, physics:next.physics, canFrameFlowers:!!flowerShot, canFrameFruit:!!fruitShot};
  }

  async function still() {
    const ratio = renderer.getPixelRatio();
    const prev = renderer.getSize(new T.Vector2());
    const factor = 3840 / Math.max(prev.x,prev.y);
    try {
      renderer.setPixelRatio(1);
      renderer.setSize(Math.round(prev.x*factor),Math.round(prev.y*factor),false);
      draw();
      return await new Promise((resolve,reject) => canvas.toBlob(b=>b ? resolve(b) : reject(Error('PNG encoding failed'))));
    } finally {
      renderer.setPixelRatio(ratio);
      renderer.setSize(prev.x,prev.y,false);
      update();
    }
  }
  async function exportAsset(format, name) {
    const { exportPortrait } = await import('./portrait-export.js');
    return exportPortrait(tree, floor, format, name);
  }
  return {build,look,frame,still,exportAsset,rotate(on){controls.autoRotate=on;}};
}
