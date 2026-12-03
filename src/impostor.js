// Baked impostors: the tree is rendered from N directions around its
// vertical axis into an albedo atlas and a normal atlas. At runtime a
// camera-facing quad picks (and blends) the two nearest views and
// relights them with the sun, so distant forests stay lit correctly.
import * as THREE from 'three';
import { GUST_GLSL } from './wind.js';

export class ImpostorBaker {
  constructor(renderer) {
    this.renderer = renderer;
  }

  bake(source, { frames = 16, cols = 4, res = 512, height, radius }) {
    const r = this.renderer;
    const rows = Math.ceil(frames / cols);
    const W = cols * res, H = rows * res;
    const half = Math.max(height * 0.52, radius * 1.04);
    const cy = height * 0.5;
    const mk = (srgb) => {
      const rt = new THREE.WebGLRenderTarget(W, H, { samples: 0, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
      rt.texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      return rt;
    };
    const albedo = mk(true);
    const normal = mk(false);

    // bake-only materials
    const scene = new THREE.Scene();
    const albedoMats = [], normalMats = [];
    source.traverse((o) => {
      if (!o.isMesh || !o.visible) return;
      const m = o.material;
      const am = new THREE.MeshBasicMaterial({ map: m.map, vertexColors: true, alphaTest: m.alphaTest || 0, side: THREE.DoubleSide, color: m.color });
      const nm = new THREE.ShaderMaterial({
        uniforms: { map: { value: m.map }, useMap: { value: m.alphaTest > 0 ? 1 : 0 } },
        side: THREE.DoubleSide,
        vertexShader: `varying vec3 vN; varying vec2 vUv;
          void main(){ vUv = uv; vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `uniform sampler2D map; uniform int useMap; varying vec3 vN; varying vec2 vUv;
          void main(){ if (useMap == 1 && texture2D(map, vUv).a < 0.5) discard;
            vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n; if (n.z < 0.0) n.z *= 0.3; n = normalize(n);
            gl_FragColor = vec4(n * 0.5 + 0.5, 1.0); }`,
      });
      const mesh = new THREE.Mesh(o.geometry, am);
      o.updateWorldMatrix(true, false);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(o.matrixWorld);
      scene.add(mesh);
      albedoMats.push([mesh, am]);
      normalMats.push([mesh, nm]);
    });

    const cam = new THREE.OrthographicCamera(-half, half, half, -half, 0.1, half * 6);
    const prevTarget = r.getRenderTarget();
    const prevClear = new THREE.Color();
    r.getClearColor(prevClear);
    const prevAlpha = r.getClearAlpha();
    const prevScissor = r.getScissorTest();
    const prevVp = r.getViewport(new THREE.Vector4());
    const prevSc = r.getScissor(new THREE.Vector4());
    const prevTone = r.toneMapping;
    r.toneMapping = THREE.NoToneMapping;
    r.setScissorTest(true);

    for (const [pass, target] of [['a', albedo], ['n', normal]]) {
      for (const [mesh, mat] of pass === 'a' ? albedoMats : normalMats) mesh.material = mat;
      r.setRenderTarget(target);
      if (pass === 'a') r.setClearColor(new THREE.Color(0.18, 0.22, 0.12), 0);
      else r.setClearColor(new THREE.Color(0.5, 0.5, 1.0), 0);
      target.viewport.set(0, 0, W, H);
      target.scissor.set(0, 0, W, H);
      target.scissorTest = false;
      r.setRenderTarget(target);
      r.clear(true, true, true);
      for (let f = 0; f < frames; f++) {
        const az = (f / frames) * Math.PI * 2;
        cam.position.set(Math.sin(az) * half * 3, cy, Math.cos(az) * half * 3);
        cam.lookAt(0, cy, 0);
        cam.updateMatrixWorld();
        const x = (f % cols) * res, y = (rows - 1 - Math.floor(f / cols)) * res;
        target.viewport.set(x, y, res, res);
        target.scissor.set(x, y, res, res);
        target.scissorTest = true;
        r.setRenderTarget(target);
        r.render(scene, cam);
      }
    }
    for (const t of [albedo, normal]) { t.viewport.set(0, 0, W, H); t.scissor.set(0, 0, W, H); t.scissorTest = false; }
    r.setRenderTarget(prevTarget);
    r.setScissorTest(prevScissor);
    r.setViewport(prevVp);
    r.setScissor(prevSc);
    r.setClearColor(prevClear, prevAlpha);
    r.toneMapping = prevTone;
    for (const [, m] of albedoMats) m.dispose();
    for (const [, m] of normalMats) m.dispose();

    return { albedo, normal, frames, cols, rows, half, cy, W, H, res };
  }
}

export function impostorMaterial(bake, uniforms) {
  return new THREE.ShaderMaterial({
    uniforms: {
      tAlbedo: { value: bake.albedo.texture },
      tNormal: { value: bake.normal.texture },
      uFrames: { value: bake.frames },
      uCols: { value: bake.cols },
      uRows: { value: bake.rows },
      uSunDir: uniforms.uSunDir,
      uSunColor: uniforms.uSunColor,
      uSky: uniforms.uSky,
      uGround: uniforms.uGround,
      uFogColor: uniforms.uFogColor,
      uFogDensity: uniforms.uFogDensity,
      uTime: uniforms.uTime,
      uWind: uniforms.uWind,
      uWindDir: uniforms.uWindDir,
      uGust: uniforms.uGust,
      uGustSpeed: uniforms.uGustSpeed,
    },
    transparent: false,
    vertexShader: /* glsl */ `
      uniform float uFrames, uCols, uRows, uTime, uWind;
      uniform vec2 uWindDir;
      ${GUST_GLSL}
      varying vec2 vUvA; varying vec2 vUvB; varying float vBlend;
      varying vec3 vRight; varying vec3 vFwd; varying float vFogDepth;
      attribute float aFade; varying float vFade;
      vec2 frameUv(float f, vec2 uv) {
        f = mod(f, uFrames);
        float cx = mod(f, uCols), cy = floor(f / uCols);
        return vec2((cx + uv.x) / uCols, 1.0 - (cy + 1.0 - uv.y) / uRows);
      }
      void main() {
        vFade = aFade;
        vec3 ipos = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        mat3 m = mat3(modelMatrix * instanceMatrix);
        float sc = length(m[0]);
        float yaw = atan(m[0].z, m[0].x); // rotation about Y
        vec3 toCam = cameraPosition - ipos; toCam.y = 0.0;
        vec3 fwd = normalize(toCam + vec3(1e-4, 0.0, 0.0));
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), fwd));
        // azimuth of the camera in the tree's own frame
        float az = atan(fwd.x, fwd.z) + yaw;
        float f = az / 6.2831853 * uFrames;
        f = mod(f + uFrames * 4.0, uFrames);
        float f0 = floor(f);
        vBlend = f - f0;
        vUvA = frameUv(f0, uv); vUvB = frameUv(f0 + 1.0, uv);
        vec3 p = ipos + right * position.x * sc + vec3(0.0, 1.0, 0.0) * position.y * sc;
        float gst = gustAt(ipos.xz);
        float py = max(position.y, 0.0);
        p.xz += uWindDir * uWind * gst * (0.65 + 0.35 * sin(uTime * 0.9 + ipos.x * 0.1)) * 0.0008 * py * py * sc;
        vRight = right; vFwd = fwd;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        vFogDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vFade;
      float fadeDither(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
      uniform sampler2D tAlbedo, tNormal;
      uniform vec3 uSunDir, uSunColor, uSky, uGround, uFogColor;
      uniform float uFogDensity;
      varying vec2 vUvA; varying vec2 vUvB; varying float vBlend;
      varying vec3 vRight; varying vec3 vFwd; varying float vFogDepth;
      void main() {
        if (vFade != 0.0) { float dth = fadeDither(gl_FragCoord.xy); if (vFade > 0.0 ? dth >= vFade : dth < 1.0 + vFade) discard; }
        vec4 a = mix(texture2D(tAlbedo, vUvA), texture2D(tAlbedo, vUvB), vBlend);
        if (a.a < 0.5) discard;
        vec3 nb = mix(texture2D(tNormal, vUvA).xyz, texture2D(tNormal, vUvB).xyz, vBlend) * 2.0 - 1.0;
        vec3 n = normalize(vRight * nb.x + vec3(0.0, 1.0, 0.0) * nb.y + vFwd * nb.z);
        vec3 alb = a.rgb;
        n = normalize(n + vec3(0.0, 0.45, 0.0)); // foliage reads as lit from above
        float ndl = clamp(dot(n, uSunDir) * 0.6 + 0.4, 0.0, 1.0);
        vec3 amb = mix(uGround, uSky, n.y * 0.5 + 0.5);
        vec3 col = alb * (uSunColor * (ndl + 0.3) + amb * 1.3);
        float fog = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
        col = mix(col, uFogColor, clamp(fog, 0.0, 1.0));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

export function impostorGeometry(bake) {
  const g = new THREE.PlaneGeometry(bake.half * 2, bake.half * 2);
  g.translate(0, bake.cy, 0);
  return g;
}

// read an atlas back as a PNG data URL (for export)
export function atlasToPNG(renderer, rt) {
  const { width: W, height: H } = rt;
  const buf = new Uint8Array(W * H * 4);
  renderer.readRenderTargetPixels(rt, 0, 0, W, H, buf);
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(W, H);
  for (let y = 0; y < H; y++) img.data.set(buf.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
  ctx.putImageData(img, 0, 0);
  return cv.toDataURL('image/png');
}
