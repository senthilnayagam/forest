// Place full-sized fruit at the nearest clear position along X or Z. Sweep
// intervals at the original height, so a pod never climbs up its own stem.
// The bounds include curved tips but exclude the flexible supporting stalk.
import { Box3, Vector3 } from 'three';

export function fruitSpacing(size) {
  const placed = [];
  const point = new Vector3();
  const gap = Math.max(.001, size*.045);

  function slide(box,axis,sign) {
    const other = axis==='x' ? 'z' : 'x';
    const ranges = [];
    for (const b of placed) {
      if (b.min.y>box.max.y || b.max.y<box.min.y ||
          b.min[other]>box.max[other] || b.max[other]<box.min[other]) continue;
      const lo=b.min[axis]-box.max[axis], hi=b.max[axis]-box.min[axis];
      if (sign>0 && hi>=0) ranges.push([lo,hi]);
      if (sign<0 && lo<=0) ranges.push([-hi,-lo]);
    }
    ranges.sort((a,b)=>a[0]-b[0]);
    let distance=0;
    for (const [lo,hi] of ranges) {
      if (lo>distance) break;
      distance=Math.max(distance,hi+1e-5);
    }
    return distance*sign;
  }

  return (positions,first,anchor)=>{
    const box=new Box3();
    for(let i=first*3;i<positions.length;i+=3) box.expandByPoint(point.fromArray(positions,i));
    box.expandByScalar(gap*.5);
    const shift=new Vector3();
    if (placed.some(b=>box.intersectsBox(b))) {
      const radial=box.getCenter(point).sub(anchor).setY(0).normalize();
      let best=Infinity;
      for(const axis of ['x','z']) for(const sign of [-1,1]) {
        const offset=slide(box,axis,sign);
        // Prefer to spread away from the branch or trunk.
        const cost=Math.abs(offset)*(1-.45*sign*radial[axis]);
        if(cost>=best) continue;
        best=cost;
        shift.set(0,0,0)[axis]=offset;
      }
      box.translate(shift);
      for(let i=first*3;i<positions.length;i+=3) {
        positions[i]+=shift.x;
        positions[i+2]+=shift.z;
      }
    }
    placed.push(box);
    return shift;
  };
}

// Append pedicels to the wood mesh, keeping fruit geometry independently
// selectable and using the existing bark, shadow and export paths.
export function fruitStalks({pos,nrm,col,uv,wind,idx}) {
  const direction=new Vector3(), u=new Vector3(), v=new Vector3(), normal=new Vector3();
  return (a,b,r,bend,phase,packedBase=false)=>{
    const start=pos.length/3;
    direction.subVectors(b,a).normalize();
    u.set(0,0,1);
    if(Math.abs(direction.z)>.95) u.set(1,0,0);
    u.cross(direction).normalize();
    v.crossVectors(direction,u);
    for(let j=0;j<4;j++) {
      const angle=j*Math.PI/2;
      normal.copy(u).multiplyScalar(Math.cos(angle)).addScaledVector(v,Math.sin(angle));
      for(const end of [0,1]) {
        const p=end ? b : a, radius=end ? r*.75 : r;
        pos.push(p.x+normal.x*radius,p.y+normal.y*radius,p.z+normal.z*radius);
        nrm.push(normal.x,normal.y,normal.z);
        col.push(.68,.85,.48);
        uv.push(j/4,end);
        wind.push(bend,phase,end || packedBase ? -1 : 0,0);
      }
      const i=start+j*2,next=start+(j+1)%4*2;
      idx.push(i,next,i+1,next,next+1,i+1);
    }
  };
}
