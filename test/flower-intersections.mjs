// Independent of the placement algorithm. Intersect actual triangles of the
// indexed petal grids with all meshes, including non-indexed fruit.
import {Box3, Ray, Triangle, Vector3} from 'three';

function read(g,i,t) {
  const a=g.index?.array;
  return t.setFromAttributeAndIndices(g.attributes.position,a?.[i]??i,a?.[i+1]??i+1,a?.[i+2]??i+2);
}

const ray=new Ray(), hit=new Vector3();
function cuts(a,b,t) {
  ray.origin.copy(a);
  ray.direction.subVectors(b,a);
  const length=ray.direction.length();
  if (length<1e-7) return false;
  ray.direction.divideScalar(length);
  if (!ray.intersectTriangle(t.a,t.b,t.c,false,hit)) return false;
  const d=hit.distanceTo(a);
  return d>1e-7 && d<length-1e-7;
}
export function crosses(a,b) {
  return cuts(a.a,a.b,b)||cuts(a.b,a.c,b)||cuts(a.c,a.a,b)||
    cuts(b.a,b.b,a)||cuts(b.b,b.c,a)||cuts(b.c,b.a,a);
}

// Split at the median of the longest dimension to keep the full-library
// audit practical on mature trees with hundreds of thousands of triangles.
function hierarchy(parts) {
  const box=new Box3();
  for (const p of parts) box.union(p.box);
  if (parts.length<=5) return {box,parts};
  const size=box.getSize(new Vector3());
  const axis=size.x>size.y && size.x>size.z ? 'x' : size.y>size.z ? 'y' : 'z';
  parts.sort((a,b)=>a.box.min[axis]-b.box.min[axis]);
  const mid=parts.length>>1;
  return {box,left:hierarchy(parts.slice(0,mid)),right:hierarchy(parts.slice(mid))};
}
function visit(node,box,check) {
  if (!node.box.intersectsBox(box)) return;
  if (!node.parts) {
    visit(node.left,box,check);
    visit(node.right,box,check);
  } else for (const p of node.parts) if (p.box.intersectsBox(box)) check(p);
}

export function intersections(lod) {
  const g=lod.flowers, idx=g.index.array, uv=g.attributes.uv;
  const parts=[];
  let last=-1, part;
  for(let i=0;i<idx.length;i+=3) {
    const x=idx[i],y=idx[i+1],z=idx[i+2];
    // Only the petals have varying UVs. Each starts a fresh grid.
    if(Math.max(uv.getY(x),uv.getY(y),uv.getY(z))===0) continue;
    if(Math.min(x,y,z)>last) {
      part={id:parts.length,box:new Box3(),faces:[]};
      parts.push(part);
    }
    last=Math.max(last,x,y,z);
    const t=read(g,i,new Triangle());
    t.outer=Math.min(uv.getY(x),uv.getY(y),uv.getY(z))>.24;
    t.box=new Box3().setFromPoints([t.a,t.b,t.c]);
    part.faces.push(t);
    part.box.expandByPoint(t.a).expandByPoint(t.b).expandByPoint(t.c);
  }
  const tree=hierarchy(parts);
  const row={petals:parts.length,pairs:0};
  for(const a of parts) visit(tree,a.box,b=>{
    if (b.id<a.id && a.faces.some(t=>b.faces.some(o=>t.box.intersectsBox(o.box)&&crosses(t,o)))) row.pairs++;
  });
  for(const key of ['branches','leaves','fruit','cinematic','supports']) {
    const supports=key==='supports';
    const mesh=supports ? g : lod[key],hits=new Set(),t=new Triangle(),box=new Box3();
    const n=mesh?.index?.count??mesh?.attributes.position?.count??0;
    const check=a=>{
      if (!hits.has(a) && a.faces.some(o=>(!supports||o.outer)&&o.box.intersectsBox(box)&&crosses(t,o))) hits.add(a);
    };
    for(let i=0;i<n;i+=3) {
      // Test the exposed petal against buds, stems, anthers and filaments.
      // The inner ring intentionally attaches to the receptacle.
      if (supports && Math.max(uv.getY(idx[i]),uv.getY(idx[i+1]),uv.getY(idx[i+2]))>0) continue;
      read(mesh,i,t);
      box.makeEmpty().expandByPoint(t.a).expandByPoint(t.b).expandByPoint(t.c);
      visit(tree,box,check);
    }
    row[key]=hits.size;
  }
  return row;
}
