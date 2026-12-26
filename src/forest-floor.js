// Seeded, metre-scale ground for a single tree portrait. No external assets.
import * as THREE from 'three';
import { hashSeed, makeRng } from './rng.js';

const TAU = Math.PI * 2;
const { smoothstep, clamp } = THREE.MathUtils;

// Periodic value noise shared by the fine soil texture and broad vegetation patches.
export function field(rng, n) {
  const table = Float32Array.from({ length: n * n }, () => rng.signed());
  return (x, z) => {
    const i = Math.floor(x), j = Math.floor(z);
    const a = i & (n - 1), b = (i + 1) & (n - 1);
    const c = (j & (n - 1)) * n, d = ((j + 1) & (n - 1)) * n;
    const u = smoothstep(x - i, 0, 1), v = smoothstep(z - j, 0, 1);
    return (table[c+a] * (1-u) + table[c+b] * u) * (1-v)
      + (table[d+a] * (1-u) + table[d+b] * u) * v;
  };
}

function soilTexture(rng) {
  const n = 256, data = new Uint8Array(n * n * 4), noise = field(rng, 16);
  for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i += 4) {
    const patches = noise(x/16, y/16) * 24 + noise(x/4, y/4) * 30;
    const grain = 199 + patches + rng.signed() * 36 + (rng.chance(0.04) ? -54 : 0);
    data[i] = clamp(grain, 0, 255);
    data[i+1] = clamp(grain - 0.12 * patches, 0, 255);
    data[i+2] = clamp(grain - 0.34 * patches, 0, 255);
    data[i+3] = 255;
  }
  const map = new THREE.DataTexture(data, n, n);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = true;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}

function terrain(rng, crown, trunk, moist) {
  // Concentrate triangles near the roots, then space them out across the hills.
  const half = 85, stride = 2 * half + 1;
  const grid = new THREE.PlaneGeometry(1, 1, half * 2, half * 2);
  const { position, uv } = grid.attributes;
  const colors = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3);
  const axis = Array.from({ length: stride }, (_, i) => {
    const u = Math.abs(i - half) / half;
    return Math.sign(i - half) * (3 * u + 27 * u ** 3 + 470 * u ** 14);
  });
  const noise = field(rng, 64);
  const earth = new THREE.Color(moist ? '#84694a' : '#9d794e');
  const meadow = new THREE.Color(moist ? '#748342' : '#919048');
  const color = new THREE.Color();
  const cover = (x, z, r) => {
    const patches = noise(x * 0.33, z * 0.33) + 0.42 * noise(x * 1.3, z * 1.3);
    return smoothstep(0.45 * patches + smoothstep(r, trunk, crown * 1.2), 0.02, 1.25);
  };
  for (let j = 0, i = 0; j < stride; j++) for (let k = 0; k < stride; k++, i++) {
    const x = axis[k], z = axis[j], r = Math.hypot(x, z);
    const shade = 0.32 + 0.38 * smoothstep(r, trunk * 0.6, trunk * 3)
      + 0.30 * smoothstep(r, 0, crown * 1.2);
    const rise = 0.21 * noise(0.16 * x, 0.16 * z) + 0.046 * noise(x, z)
      + 0.012 * noise(4 * x, 4 * z);
    const hills = smoothstep(r, 50, 180);
    const ridge = 12 + 8 * noise(x/100,z/100) + 3 * noise(x/38,z/38);
    const y = rise * smoothstep(r, trunk, 2.5) * (1 - hills) + hills * ridge;
    position.setXYZ(i, x, y, z);
    uv.setXY(i, x / 2.6, z / 2.6);
    color.copy(earth).lerp(meadow, cover(x, z, r))
      .multiplyScalar(shade * (1 + 0.26 * noise(x * 0.6, z * 0.6) + 0.09 * noise(x * 5, z * 5)));
    color.multiplyScalar(1 - .6 * hills);
    colors.setXYZ(i, color.r, color.g, color.b);
  }
  grid.setAttribute('color', colors);
  grid.computeVertexNormals();

  // Sample the exact triangle beneath each instance, including the diagonal
  // in PlaneGeometry. Evaluating noise again would float props on coarse cells.
  function cell(x) {
    let lo = 0, hi = stride - 1;
    while (hi > lo + 1) {
      const mid = (lo + hi) >> 1;
      if (axis[mid] <= x) lo = mid;
      else hi = mid;
    }
    return lo;
  }
  function elevation(x, z) {
    const k = cell(x), j = cell(z), i = k + j * stride;
    const u = (x - axis[k]) / (axis[k+1] - axis[k]);
    const v = (z - axis[j]) / (axis[j+1] - axis[j]);
    const b = position.getY(i+1), c = position.getY(i+stride);
    return u + v < 1
      ? position.getY(i) * (1-u-v) + b * u + c * v
      : position.getY(i+stride+1) * (u+v-1) + b * (1-v) + c * (1-u);
  }
  const map = soilTexture(rng);
  const mesh = new THREE.Mesh(grid, new THREE.MeshStandardMaterial({
    map, bumpMap: map, bumpScale: 0.018, vertexColors: true, roughness: 0.97,
  }));
  mesh.name = 'Soil';
  mesh.receiveShadow = true;
  return { mesh, elevation, cover, map };
}

// Folded and curved strips. A single litter leaf has a raised edge, while
// a tuft contains several bowed blades with darker, narrower bases.
export function foliage(rng, grass) {
  const pos = [], colors = [], indices = [];
  const steps = grass ? 3 : 5;
  for (let i = 0; i < (grass ? 7 : 1); i++) {
    const az = i * 2.4 + rng.signed() * 0.34, dx = Math.cos(az), dz = Math.sin(az);
    const lean = rng.range(0.18, 0.85), height = rng.range(0.52, 1.1);
    const base = pos.length / 3;
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const l = grass ? lean * (0.14 + t*t) : t - 0.5;
      const w = grass ? 0.047 * (1 - 0.99 * t*t) : 0.23 * Math.sin(Math.PI * t) + 0.008;
      for (const side of [-1, 1]) {
        const y = grass ? height * t * (1 - 0.46 * lean * t)
          : 0.45 * l*l + 0.038 * (1 + side) * Math.sin(TAU*t);
        pos.push(dx*l - dz*w*side, y, dz*l + dx*w*side);
        const c = grass ? 0.19 + t * 0.9 : 0.8 + 0.2 * side;
        colors.push(c, c, c * 0.88);
      }
      if (k) {
        const a = base + (k - 1) * 2;
        indices.push(a, a+1, a+2, a+2, a+1, a+3);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Tapered, meandering surface roots that disappear into the soil.
function roots(rng, trunk, elevation) {
  const vertices = [], indices = [], uv = [];
  const count = rng.int(5, 9), rings = 18, sides = 12;
  for (let i = 0; i < count; i++) {
    const start = vertices.length / 3, direction = TAU * i / count + rng.signed() * 0.24;
    const length = trunk * rng.range(3.8, 7.3), width = trunk * rng.range(0.26, 0.48);
    const bend = rng.signed() * 0.4;
    for (let j = 0; j <= rings; j++) {
      const t = j / rings, a = direction + bend * Math.sin(4*t);
      const dx = Math.cos(a), dz = Math.sin(a), x = dx*length*t, z = dz*length*t;
      const y = elevation(x,z) + width * (1.18 * Math.exp(-t*6) - t*t*0.38);
      const r = width * (1 - 0.95*t);
      for (let k = 0; k < sides; k++) {
        const angle = TAU * k / sides, w = Math.cos(angle) * r;
        vertices.push(x - dz*w, y + Math.sin(angle) * r * (1.35 - t), z + dx*w);
        uv.push(k / sides, t * length / (TAU*width));
        if (j) {
          const b = start + (j-1) * sides, u = b+k, v = b+(k+1)%sides;
          indices.push(u,u+sides,v, v,u+sides,v+sides);
        }
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function createForestFloor({ height, radius, trunkRadius, seed = 1, species = 'oak', bark = null, litter = 510 }) {
  const group = new THREE.Group();
  group.name = 'Forest floor';
  const rng = makeRng(hashSeed('forest-floor', species, seed));
  const crown = clamp(radius, 0.9, 20);
  const trunk = clamp(trunkRadius ?? height * 0.022, 0.05, 1.2);
  const extent = clamp(Math.max(height, crown * 2) * 1.45, 7, 38);
  const moist = ['banana', 'bamboo', 'mango', 'banyan', 'coconut', 'areca'].includes(species);
  const { mesh, elevation, cover, map } = terrain(rng, crown, trunk, moist);
  group.elevation = elevation;
  group.add(mesh);
  if (!['banana','bamboo','coconut','palmyra','date','palm','areca','fern','papaya','mangrove'].includes(species)) {
    const wood = new THREE.Mesh(roots(rng, trunk, elevation),
      new THREE.MeshStandardMaterial({ color: bark ? 0xb9af9e : 0x59402b, roughness: 1,
        map: bark?.map ?? null, normalMap: bark?.normalMap ?? null,
        bumpMap: map, bumpScale: 0.015 }));
    wood.name = 'Surface roots';
    wood.receiveShadow = wood.castShadow = true;
    group.add(wood);
  }
  function scatter(name, geo, count, palette, scale) {
    const material = new THREE.MeshStandardMaterial({
      vertexColors: !!geo.attributes.color, side: THREE.DoubleSide, roughness: 0.94,
    });
    const instances = new THREE.InstancedMesh(geo, material, count);
    instances.name = name;
    instances.receiveShadow = true;
    instances.castShadow = name !== 'Grass';
    const pivot = new THREE.Object3D(), tint = new THREE.Color();
    const up = new THREE.Vector3(0, 1, 0), normal = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      const r = trunk + (scale - trunk) * rng.next() ** 0.68;
      const a = rng.next() * TAU, x = Math.cos(a)*r, z = Math.sin(a)*r;
      const growth = cover(x, z, r);
      const y = elevation(x,z);
      pivot.position.set(x, y, z);
      pivot.rotation.set(0, rng.next()*TAU, 0);
      if (name === 'Grass') {
        const h = rng.range(0.09, 0.36) * (0.16 + growth) * (1 - smoothstep(r, scale*0.7, scale));
        pivot.scale.setScalar(Math.max(0.001, h));
        pivot.position.y -= 0.005;
      } else if (name === 'Stones') {
        const w = 0.018 + 0.19 * rng.next() ** 4;
        pivot.scale.set(w, w*rng.range(0.32,0.85), w*rng.range(0.52,1.18));
        pivot.position.y -= w * 0.08;
      } else {
        const twig = name === 'Twigs';
        const l = twig ? rng.range(0.12,0.48) : rng.range(0.06,0.21);
        const d = twig ? rng.range(0.003,0.014) : l;
        pivot.scale.set(l, d, d);
        // Align long, thin objects to the ground so their tips do not hover.
        const step = 0.35 * l;
        normal.set(elevation(x-step,z) - elevation(x+step,z), 2*step,
          elevation(x,z-step) - elevation(x,z+step)).normalize();
        pivot.quaternion.setFromUnitVectors(up, normal);
        pivot.rotateY(rng.next() * TAU);
        pivot.position.y += twig ? d*0.5 : 0.004;
      }
      // Scale near-ground detail to the specimen in the macro views.
      const scaleFactor = clamp(height/3,.18,1);
      if (name === 'Grass' || name === 'Stones') pivot.scale.multiplyScalar(scaleFactor);
      pivot.updateMatrix();
      instances.setMatrixAt(i, pivot.matrix);
      tint.setHex(palette[rng.int(0,palette.length-1)]);
      instances.setColorAt(i, tint.multiplyScalar(rng.range(0.68,1.15)));
    }
    group.add(instances);
  }
  scatter('Grass', foliage(rng, true), 2200, [0x789342,0x8d9c47,0x577631,0xa5a957,0x618339], extent);
  const stone = new THREE.IcosahedronGeometry(1,1);
  const rock = stone.attributes.position;
  for (let i=0;i<rock.count;i++) {
    const x=rock.getX(i),y=rock.getY(i),z=rock.getZ(i);
    const r = .92+.13*Math.sin(5*x+3*y)*Math.cos(4*z-y);
    rock.setXYZ(i,x*r+.14*y,Math.max(-.58,y*r),z*r);
  }
  stone.computeVertexNormals();
  scatter('Stones', stone, 135, [0x85755f,0x767165,0x5b544d], extent * 0.58);
  scatter('Leaf litter', foliage(rng, false), litter, [0xaa7938,0x86652c,0x806433,0xb58946,0x714528], Math.max(3, crown*1.25));
  const twig = new THREE.CylinderGeometry(.38,1,1,6,5).rotateZ(Math.PI/2);
  const wood = twig.attributes.position;
  for (let i=0;i<wood.count;i++) {
    const t = wood.getX(i)+.5;
    wood.setZ(i,wood.getZ(i)+1.25*Math.sin(t*5)+.36*Math.sin(t*13));
    wood.setY(i,wood.getY(i)+.42*Math.sin(t*7));
  }
  twig.computeVertexNormals();
  scatter('Twigs', twig, 68, [0x604a31,0x4f3923], Math.max(3, crown*1.18));
  group.dispose = () => {
    if (!group.children.length) return;
    for (const child of group.children) {
      if (child.isInstancedMesh) child.dispose();
      child.geometry.dispose();
      child.material.dispose();
    }
    map.dispose();
    group.clear();
  };
  return group;
}
