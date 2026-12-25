import { clampExportColors } from '../src/export-colors.js';

// Minimal glTF 2.0 binary (GLB) writer for the tree meshes: indexed
// triangles with POSITION / NORMAL / TEXCOORD_0 / COLOR_0, PBR materials with
// embedded PNG textures, and a node hierarchy (one node per LOD).
export class GLBWriter {
  constructor() {
    this.json = { asset: { version: '2.0', generator: 'forest tree generator CLI' }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [],
      materials: [], textures: [], images: [], samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }], accessors: [], bufferViews: [], buffers: [{ byteLength: 0 }] };
    this.chunks = [];
    this.length = 0;
  }
  _view(buf, target) {
    const pad = (4 - (this.length % 4)) % 4;
    if (pad) { this.chunks.push(Buffer.alloc(pad)); this.length += pad; }
    const b = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
    this.chunks.push(Buffer.from(b));
    const view = { buffer: 0, byteOffset: this.length, byteLength: b.length };
    if (target) view.target = target;
    this.length += b.length;
    this.json.bufferViews.push(view);
    return this.json.bufferViews.length - 1;
  }
  _accessor(arr, type, comps, { target, minmax = false, componentType } = {}) {
    const view = this._view(arr, target);
    const acc = { bufferView: view, componentType: componentType ?? 5126, count: arr.length / comps, type };
    if (minmax) {
      const mn = new Array(comps).fill(Infinity), mx = new Array(comps).fill(-Infinity);
      for (let i = 0; i < arr.length; i++) { const c = i % comps; if (arr[i] < mn[c]) mn[c] = arr[i]; if (arr[i] > mx[c]) mx[c] = arr[i]; }
      acc.min = mn; acc.max = mx;
    }
    this.json.accessors.push(acc);
    return this.json.accessors.length - 1;
  }
  image(png, name) {
    const view = this._view(png);
    this.json.images.push({ bufferView: view, mimeType: 'image/png', name });
    this.json.textures.push({ sampler: 0, source: this.json.images.length - 1 });
    return this.json.textures.length - 1;
  }
  material(m) { this.json.materials.push(m); return this.json.materials.length - 1; }
  // geometry: a three.js BufferGeometry
  mesh(name, geometry, material) {
    const a = geometry.attributes;
    if (!a.position || !a.position.count) return null;
    const attributes = { POSITION: this._accessor(new Float32Array(a.position.array), 'VEC3', 3, { target: 34962, minmax: true }) };
    if (a.normal) attributes.NORMAL = this._accessor(new Float32Array(a.normal.array), 'VEC3', 3, { target: 34962 });
    if (a.uv) attributes.TEXCOORD_0 = this._accessor(new Float32Array(a.uv.array), 'VEC2', 2, { target: 34962 });
    if (a.color) {
      const color = a.color.clone();
      clampExportColors(color);
      attributes.COLOR_0 = this._accessor(color.array, color.itemSize === 4 ? 'VEC4' : 'VEC3', color.itemSize, { target: 34962 });
    }
    const prim = { attributes, material, mode: 4 };
    if (geometry.index) {
      const n = a.position.count;
      const idx = n > 65535 ? new Uint32Array(geometry.index.array) : new Uint16Array(geometry.index.array);
      prim.indices = this._accessor(idx, 'SCALAR', 1, { target: 34963, componentType: n > 65535 ? 5125 : 5123 });
    }
    this.json.meshes.push({ name, primitives: [prim] });
    return this.json.meshes.length - 1;
  }
  node(n) { this.json.nodes.push(n); return this.json.nodes.length - 1; }
  toBuffer(rootNodes) {
    this.json.scenes[0].nodes = rootNodes;
    const bin = Buffer.concat(this.chunks);
    const binPad = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4)]);
    this.json.buffers[0].byteLength = binPad.length;
    for (const k of ['textures', 'images', 'materials']) if (!this.json[k].length) delete this.json[k];
    if (!this.json.textures) delete this.json.samplers;
    let js = Buffer.from(JSON.stringify(this.json), 'utf8');
    js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
    const header = Buffer.alloc(12);
    header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4);
    header.writeUInt32LE(12 + 8 + js.length + 8 + binPad.length, 8);
    const jh = Buffer.alloc(8); jh.writeUInt32LE(js.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
    const bh = Buffer.alloc(8); bh.writeUInt32LE(binPad.length, 0); bh.writeUInt32LE(0x004e4942, 4);
    return Buffer.concat([header, jh, js, bh, binPad]);
  }
}
