import * as T from 'three';
import { makeRng } from './rng.js';
import { field, foliage } from './forest-floor.js';

// A shared metre grid lets the placement code and rendered surface agree even
// when a new forest is being generated offscreen for the screensaver.
export function woodlandTerrain() {
  const half = 260, stride = half*2+1;
  const grid = new T.PlaneGeometry(half*2,half*2,half*2,half*2);
  grid.rotateX(-Math.PI/2);
  const {position,uv} = grid.attributes;
  const noise = field(makeRng(1109),128);
  const colors = new T.BufferAttribute(new Float32Array(position.count*3),3);
  for (let i=0;i<position.count;i++) {
    const x = position.getX(i), z = position.getZ(i);
    const hills = noise(x/42,z/42)*3.8 + noise(x/11,z/11)*.77 + noise(x/3,z/3)*.14;
    position.setY(i,hills*T.MathUtils.smoothstep(Math.hypot(x,z),8,32));
    uv.setXY(i,x/6,z/6);
    const moss = .5+.5*noise(x/6,z/6);
    colors.setXYZ(i,1.2-.6*moss,.8+.48*moss,.62-.27*moss);
  }
  grid.setAttribute('color',colors);
  grid.computeVertexNormals();
  function elevation(x,z) {
    const a = Math.floor(x), b = Math.floor(z), u = x-a, v = z-b;
    const i = (b+half)*stride+a+half;
    const h = position.getY(i+1), k = position.getY(i+stride);
    return u+v<1 ? position.getY(i)*(1-u-v)+h*u+k*v :
      position.getY(i+stride+1)*(u+v-1)+h*(1-v)+k*(1-u);
  }
  return {grid,elevation};
}

// Patchy understory around the clearing and walking viewpoints.
export function understory(elevation,walk,arid) {
  const rng = makeRng(386);
  const mat = new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.93});
  const mesh = new T.InstancedMesh(foliage(rng,true),mat,arid?850:5200);
  const pivot = new T.Object3D(), tint = new T.Color();
  for (let i=0;i<mesh.count;) {
    const center = rng.chance(.52) ? walk : new T.Vector3();
    const theta = rng.next()*Math.PI*2, radius = 2+rng.next()*25;
    const x = center.x+Math.cos(theta)*radius, z = center.z+Math.sin(theta)*radius;
    const size = rng.range(.12,.53);
    tint.setHex(arid?0xb49754:rng.chance(.5)?0x869a41:0x527226);
    for(let j=0;j<16 && i<mesh.count;j++,i++) {
      const px=x+rng.signed()*1.3,pz=z+rng.signed()*1.3;
      pivot.position.set(px,elevation(px,pz)-.014,pz);
      pivot.rotation.y=rng.next()*Math.PI*2;
      pivot.scale.setScalar(size*rng.range(.46,1.32));
      pivot.updateMatrix();
      mesh.setMatrixAt(i,pivot.matrix);
      mesh.setColorAt(i,tint);
    }
  }
  mesh.receiveShadow = true;
  return mesh;
}
