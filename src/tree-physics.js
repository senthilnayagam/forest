import { Vector3 } from 'three';
import { attachmentCounts } from './mesher.js';

// Adjustable visual estimates, not measured material properties.
export const physicsControls = {
  gravity: ['Gravity (m/s²)', 0, 20, .01, 9.81],
  density: ['Wood density (kg/m³)', 200, 1200, 10, 650],
  stiffness: ['Stiffness (GPa)', .5, 25, .1, 8],
  leafMass: ['Leaf weight ×', 0, 5, .1, 1],
  fruitMass: ['Fruit weight ×', 0, 5, .1, 1],
  rain: ['Rain saturation (%)', 0, 100, 1, 0],
};
// Approximate kilograms per visible fruit, pod or bunch member.
const fruitKg = {mango:.3,jackfruit:6,coconut:1.4,palmyra:1,banana:.12,papaya:.8,
  guava:.16,bael:.45,jamun:.008,neem:.002,banyan:.003,date:.012,amla:.025};

export function physicsOptions(input = {}) {
  const out = {enabled:input?.enabled===true};
  for (const [key,[,min,max,,fallback]] of Object.entries(physicsControls)) {
    const v = input?.[key];
    out[key] = Number.isFinite(v) ? Math.min(max,Math.max(min,v)) : fallback;
  }
  return out;
}

export function poseTree(sk,p,{seed,season='summer'}={},options=p.physics) {
  const config = physicsOptions(options);
  if (!config.enabled || !config.gravity) return sk;
  const {leaves,fruit} = attachmentCounts(sk,p,seed,season);
  // The density multiplier is already included in the full-detail spray count.
  const spray = p.leaf.size ** 2 * (sk.palm ? .18 : .35) * config.leafMass * (1+config.rain/100);
  const unit = (fruitKg[p.name] ?? Math.min(.25, 350*(p.fruit?.size ?? 0)**3)) * config.fruitMass;
  const load = new Float64Array(sk.count);
  for (let i=0;i<sk.count;i++) load[i] = leaves[i]*spray + fruit[i]*unit;
  return bendSkeleton(sk,load,config);
}

// Small-angle cantilever integration. Each node ends a beam with its own
// distributed wood weight plus a distal force and moment from its children.
export function bendSkeleton(sk,load,{gravity,density,stiffness}) {
  const {parent,pos,radius,count} = sk;
  const n = sk.rootStart ?? count;
  // Treat paths to ground-reaching prop roots as rigid scaffolding. Hanging
  // roots never provide support. Free branches still flex beyond each fork.
  const supported = new Uint8Array(count);
  for (let i=count-1;i>=n;i--) {
    if (pos[i*3+1]<=0 || supported[i]) supported[parent[i]] = 1;
  }
  for (let i=n-1;i>0;i--) if (supported[i]) supported[parent[i]] = 1;
  const mass = Float64Array.from(load);
  const mx = new Float64Array(n), mz = new Float64Array(n);
  const wood = new Float64Array(n);
  const delta = new Vector3();
  function segment(i) {
    const a = parent[i]*3, b = i*3;
    return delta.set(pos[b]-pos[a],pos[b+1]-pos[a+1],pos[b+2]-pos[a+2]);
  }
  // Moment divided by g, relative to each joint. A vertical force produces
  // torque only around the horizontal axes. The shared bamboo base is fixed.
  for (let i=n-1;i>0;i--) {
    const j = parent[i];
    const d = segment(i);
    const r = radius[i], base = sk.apical[i] ? radius[j] : r;
    wood[i] = density*Math.PI*d.length()*(r*r+r*base+base*base)/3;
    const equivalent = mass[i]+wood[i]/2;
    mx[j] += mx[i]+d.z*equivalent;
    mz[j] += mz[i]-d.x*equivalent;
    mass[j] += mass[i]+wood[i];
  }
  const posed = {...sk,pos:pos.slice(),dir:sk.dir.slice()};
  const rx = new Float64Array(n), rz = new Float64Array(n);
  const axis = new Vector3(), point = new Vector3();
  let height = pos[1], extent = Math.hypot(pos[0],pos[2]), maxDrop = 0;
  for (let i=1;i<n;i++) {
    const j = parent[i], d = segment(i), len = d.length();
    if (!len || pos[i*3+1]<0 || supported[i]) {
      height = Math.max(height,pos[i*3+1]);
      extent = Math.max(extent,Math.hypot(pos[i*3],pos[i*3+2]));
      continue;
    }
    const r = Math.max(.0001,sk.apical[i] ? (radius[i]+radius[j])/2 : radius[i]);
    const scale = gravity*len/(stiffness*1e9*Math.PI*r**4/4);
    // Integrated slope and mean slope differ for end loads and self-weight.
    const end = mass[i]/2 + wood[i]/6, avg = mass[i]/3 + wood[i]/8;
    rx[i] = rx[j]+scale*(mx[i]+d.z*end);
    rz[i] = rz[j]+scale*(mz[i]-d.x*end);
    axis.set(rx[j]+scale*(mx[i]/2+d.z*avg),0,rz[j]+scale*(mz[i]/2-d.x*avg));
    const angle = axis.length();
    // Bound rotations outside the linear regime, preserving segment length.
    if (angle) d.applyAxisAngle(axis.normalize(),angle < .05 ? angle : .05+.09*Math.tanh((angle-.05)/.09));
    point.fromArray(posed.pos,j*3).add(d);
    if (point.y < 0 && pos[i*3+1]>=0) {
      d.y = -posed.pos[j*3+1];
      const ratio = Math.sqrt(Math.max(0,len*len-d.y*d.y))/(Math.hypot(d.x,d.z)||1);
      d.x *= ratio; d.z *= ratio;
      point.fromArray(posed.pos,j*3).add(d);
    }
    point.toArray(posed.pos,i*3);
    d.normalize().toArray(posed.dir,i*3);
    height = Math.max(height,point.y);
    extent = Math.max(extent,Math.hypot(point.x,point.z));
    maxDrop = Math.max(maxDrop,pos[i*3+1]-point.y);
  }
  // Keep appended root feet fixed and follow the displacement at attachment.
  for (let i=n;i<count;i++) {
    const j = parent[i], a = j*3, b = i*3;
    const follow = Math.min(1,Math.max(0,pos[b+1]/Math.max(.001,pos[a+1])));
    for (let k=0;k<3;k++) posed.pos[b+k] += follow*(posed.pos[a+k]-pos[a+k]);
    point.fromArray(posed.pos,b).sub(delta.fromArray(posed.pos,a)).normalize().toArray(posed.dir,b);
    extent = Math.max(extent,Math.hypot(posed.pos[b],posed.pos[b+2]));
  }
  posed.height = height;
  posed.extent = extent + (sk.palm ? Math.max(0,sk.extent-Math.hypot(pos[3*n-3],pos[3*n-1])) : 0);
  posed.physics = {mass:mass[0],maxDrop};
  return posed;
}
