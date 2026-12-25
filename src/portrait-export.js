// Static exports use the Lab's actual meshes, including the current selection
// of camera-dependent blades. Never edit the live geometry or cached textures.
import * as T from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { OBJExporter } from 'three/addons/exporters/OBJExporter.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { strToU8, zipSync } from 'three/addons/libs/fflate.module.js';
import { clampExportColors } from './export-colors.js';

// Bake the floor scatter so importers need neither EXT_mesh_gpu_instancing
// nor support for its nonstandard per-instance colour attribute.
function scatterGeometry(mesh) {
  const matrix = new T.Matrix4(), tint = new T.Color();
  const parts = [];
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, matrix);
    mesh.getColorAt(i, tint);
    const g = mesh.geometry.clone().applyMatrix4(matrix);
    const original = g.attributes.color;
    const color = original ?? new T.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3);
    for (let v = 0; v < color.count; v++)
      color.setXYZ(v, color.getX(v)*tint.r, color.getY(v)*tint.g, color.getZ(v)*tint.b);
    g.setAttribute('color', color);
    parts.push(g);
  }
  return mergeGeometries(parts);
}

function localSoil(source, extent) {
  // Drop the 1 km backdrop and unused vertices, keeping complete grid cells
  // under all ground props. Grid spacing increases towards the horizon.
  const g = source.clone(), p = g.attributes.position, indices = [];
  for (let i = 0; i < g.index.count; i += 3) {
    const tri = g.index.array.subarray(i, i+3);
    if (tri.some(v => Math.abs(p.getX(v)) <= extent && Math.abs(p.getZ(v)) <= extent))
      indices.push(...tri);
  }
  g.setIndex(indices);
  return g.toNonIndexed();
}

// Three's metal/roughness packer expects a drawable image. Convert the Lab's
// green-channel DataTexture into a grayscale map usable by OBJ tools too.
function roughnessCanvas(texture) {
  const { width, height, data } = texture.image;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d'), image = ctx.createImageData(width,height);
  for (let i = 0; i < data.length; i += 4) {
    image.data[i] = image.data[i+1] = image.data[i+2] = data[i+1];
    image.data[i+3] = 255;
  }
  ctx.putImageData(image,0,0);
  const map = new T.CanvasTexture(canvas);
  map.wrapS = texture.wrapS;
  map.wrapT = texture.wrapT;
  map.flipY = texture.flipY;
  return map;
}

export function staticModel(tree, floor, name) {
  const root = new T.Group();
  root.name = name;
  let extent = 0;
  if (floor) {
    const box = new T.Box3();
    for (const child of floor.children) if (child.name !== 'Soil') box.expandByObject(child);
    extent = Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z) + .5;
  }
  for (const child of [...tree.children, ...(floor?.children ?? [])]) {
    const geometry = child.isInstancedMesh ? scatterGeometry(child)
      : child.name === 'Soil' ? localSoil(child.geometry, extent) : child.geometry.clone();
    geometry.deleteAttribute('wind');
    clampExportColors(geometry.attributes.color);
    const material = child.material.clone();
    material.name = child.name.replaceAll(' ', '_');
    material.vertexColors = !!geometry.attributes.color;
    if (material.roughnessMap?.isDataTexture)
      material.roughnessMap = roughnessCanvas(material.roughnessMap);
    const mesh = new T.Mesh(geometry, material);
    mesh.name = material.name;
    mesh.applyMatrix4(child.matrixWorld);
    root.add(mesh);
  }
  root.updateMatrixWorld(true);
  return root;
}

async function png(image, channel) {
  let canvas = image;
  if (channel) {
    canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d');
    if (channel === 'roughness') {
      // The data texture is unflipped. OBJ uses the same UVs as Three.
      ctx.translate(0,image.height);
      ctx.scale(1,-1);
    }
    ctx.drawImage(image,0,0);
    if (channel === 'opacity') {
      const pixels = ctx.getImageData(0,0,image.width,image.height);
      const d = pixels.data;
      for (let i=0; i<d.length; i+=4) {
        d[i] = d[i+1] = d[i+2] = d[i+3];
        d[i+3] = 255;
      }
      ctx.putImageData(pixels,0,0);
    }
  }
  const blob = await new Promise((resolve,reject) => canvas.toBlob(
    b => b ? resolve(b) : reject(Error('Texture encoding failed')), 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}

async function archive(root, withModel) {
  const files = {}, materials = [];
  for (const mesh of root.children) {
    const m = mesh.material;
    const lines = ['newmtl '+m.name, 'Kd '+m.color.toArray().join(' '), 'Pr '+m.roughness];
    for (const [texture, suffix, field, channel] of [
      [m.map, 'color', 'map_Kd'], [m.normalMap, 'normal', 'norm'],
      [m.roughnessMap, 'roughness', 'map_Pr', 'roughness'],
      [m.alphaTest ? m.map : null, 'opacity', 'map_d', 'opacity'],
    ]) {
      if (!texture) continue;
      const filename = m.name+'_'+suffix+'.png';
      files[filename] = [await png(texture.image, channel), {level:0}];
      lines.push(field+' '+filename);
    }
    materials.push(lines.join('\n'));
  }
  if (withModel) {
    const base = root.name;
    files[base+'.mtl'] = strToU8(materials.join('\n\n')+'\n');
    files[base+'.obj'] = strToU8('mtllib '+base+'.mtl\n'+new OBJExporter().parse(root));
  }
  return new Blob([zipSync(files,{level:1})], {type:'application/zip'});
}

export async function exportPortrait(tree, floor, format, name) {
  const root = staticModel(tree, format === 'ground' ? floor : null, name);
  try {
    if (format === 'obj' || format === 'textures') return await archive(root, format === 'obj');
    const bytes = await new GLTFExporter().parseAsync(root, {binary:true});
    return new Blob([bytes], {type:'model/gltf-binary'});
  } finally {
    for (const mesh of root.children) {
      mesh.geometry.dispose();
      mesh.material.roughnessMap?.dispose();
      mesh.material.dispose();
    }
  }
}
