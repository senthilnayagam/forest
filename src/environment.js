// Lighting conditions for the preview: time of day (sun, moon, twilight),
// weather (clear → haze → mist → overcast → storm with rain & lightning),
// a procedural cloud dome with stars, ground and wind-blown grass.
import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { windUniforms, GUST_GLSL } from './wind.js';
import { makeRng } from './rng.js';

export const WEATHER = {
  clear:    { label: 'Clear',          turbidity: 2.8, rayleigh: 1.2, mie: 0.004, fog: 0.0022, fogTint: '#c4d4e2', sun: 1.0,  hemi: 1.0, cover: 0.18, dark: 0.0,  shadow: 1.0,  rain: 0,   lightning: false },
  hazy:     { label: 'Hazy / humid',   turbidity: 9,   rayleigh: 2.2, mie: 0.012, fog: 0.0042, fogTint: '#d8d6c8', sun: 0.75, hemi: 1.15, cover: 0.3, dark: 0.05, shadow: 0.75, rain: 0,   lightning: false },
  mist:     { label: 'Morning mist',   turbidity: 10,  rayleigh: 2.0, mie: 0.02,  fog: 0.02,   fogTint: '#e4e8e6', sun: 0.6,  hemi: 1.3, cover: 0.35, dark: 0.0,  shadow: 0.6,  rain: 0,   lightning: false },
  overcast: { label: 'Overcast',       turbidity: 18,  rayleigh: 0.6, mie: 0.02,  fog: 0.006,  fogTint: '#b7bec4', sun: 0.12, hemi: 1.7, cover: 1.0,  dark: 0.35, shadow: 0.15, rain: 0,   lightning: false },
  rain:     { label: 'Rain',           turbidity: 18,  rayleigh: 0.5, mie: 0.02,  fog: 0.011,  fogTint: '#9aa3aa', sun: 0.06, hemi: 1.3, cover: 1.0,  dark: 0.55, shadow: 0.08, rain: 0.6, lightning: false },
  storm:    { label: 'Thunderstorm',   turbidity: 20,  rayleigh: 0.4, mie: 0.02,  fog: 0.014,  fogTint: '#6f7880', sun: 0.03, hemi: 0.85, cover: 1.0, dark: 0.85, shadow: 0.05, rain: 1.0, lightning: true },
};

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class Environment {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;
    this.sky = new Sky();
    this.sky.scale.setScalar(4500);
    const u = this.sky.material.uniforms;
    u.mieDirectionalG.value = 0.82;
    // Forest already renders a weather-driven cloud and star dome.
    u.cloudCoverage.value = 0;
    // Expose the visible atmosphere separately from the tree. Keep the HDR
    // sky used for reflections independent of this display adjustment.
    u.skyGain = { value: new THREE.Color() };
    this.sky.material.fragmentShader = 'uniform vec3 skyGain;\n' +
      this.sky.material.fragmentShader.replace('#include <tonemapping_fragment>',
        'gl_FragColor.rgb *= skyGain;\n#include <tonemapping_fragment>');
    scene.add(this.sky);

    this.sun = new THREE.DirectionalLight(0xffffff, 3.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    this.sun.shadow.radius = 3;
    scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xcadaf2, 0x4a4030, 0.7);
    scene.add(this.hemi);

    this.fog = new THREE.FogExp2(0xc8d6e0, 0.004);
    scene.fog = this.fog;

    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envScene = new THREE.Scene();
    this.envSky = new Sky();
    this.envSky.material.uniforms.cloudCoverage.value = 0;
    // Direct sunlight already comes from the shadow-casting directional light.
    this.envSky.material.uniforms.showSunDisc.value = 0;
    this.envSky.scale.setScalar(1000);
    this.envScene.add(this.envSky);

    this.shared = {
      uSunDir: { value: new THREE.Vector3() },
      uSunColor: { value: new THREE.Color() },
      uSky: { value: new THREE.Color() },
      uGround: { value: new THREE.Color() },
      uFogColor: { value: new THREE.Color() },
      uFogDensity: { value: 0.004 },
      uTime: windUniforms.uTime,
      uWind: windUniforms.uWind,
      uWindDir: windUniforms.uWindDir,
      uGust: windUniforms.uGust,
      uGustSpeed: windUniforms.uGustSpeed,
    };

    this.buildClouds();
    this.buildRain();
    this.buildGround();
    this.grass = null;
    this.hours = 10;
    this.azOffset = 0;
    this.weatherName = 'clear';
    this.exposureMul = 1;
    this.flash = 0;
    this.nextFlash = 4;
    this.envTimer = 0;
    this.setConditions({ hours: 10, weather: 'clear' });
  }

  // ── clouds + stars dome ─────────────────────────────────────
  buildClouds() {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: windUniforms.uTime, uWindDir: windUniforms.uWindDir,
        uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 1, 1) },
        uCover: { value: 0.2 }, uDark: { value: 0 }, uNight: { value: 0 }, uFlash: { value: 0 },
        uFogColor: { value: new THREE.Color() }, uAmb: { value: new THREE.Color(0.6, 0.65, 0.7) },
      },
      side: THREE.BackSide, transparent: true, depthWrite: false, fog: false,
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`,
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        uniform float uTime, uCover, uDark, uNight, uFlash;
        uniform vec2 uWindDir; uniform vec3 uSunDir, uSunCol, uFogColor, uAmb;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
        float fbm(vec2 p){ float s=0.0, a=0.5; for(int i=0;i<6;i++){ s+=a*n(p); p=p*2.03+vec2(1.7,9.2); a*=0.5; } return s; }
        void main(){
          vec3 d = normalize(vDir);
          float up = d.y;
          vec2 p = d.xz / (max(up, 0.0) + 0.12) * 1.3 + uWindDir * uTime * 0.012;
          float f = fbm(p);
          float c = smoothstep(1.0 - uCover - 0.12, 1.0 - uCover + 0.3, f);
          c = max(c, smoothstep(0.85, 1.0, uCover)); // full overcast deck
          float detail = fbm(p * 3.0 + 4.0);
          vec3 base = mix(vec3(0.97), vec3(0.32, 0.34, 0.37), uDark) * (0.85 + 0.3 * detail);
          float sunSide = pow(max(dot(d, uSunDir), 0.0), 6.0);
          vec3 col = base * (uAmb + uSunCol * (0.35 + 0.65 * sunSide) * (1.0 - 0.8 * uDark));
          col += vec3(0.75, 0.8, 1.0) * uFlash * (0.6 + 0.8 * detail);
          float hz = 1.0 - smoothstep(0.0, 0.28, up);
          col = mix(col, uFogColor, hz * 0.85);
          float alpha = c * smoothstep(-0.05, 0.06, up);
          // stars on clear night sky
          vec2 sp = floor(d.xz / (up + 0.25) * 260.0);
          float star = step(0.9975, h(sp)) * uNight * (1.0 - c) * smoothstep(0.05, 0.3, up);
          star *= 0.6 + 0.4 * sin(uTime * 3.0 + h(sp + 7.0) * 40.0);
          // night: a deep blue-black dome over the (too bright) daytime sky model
          vec3 nightSky = mix(vec3(0.004, 0.006, 0.014), vec3(0.03, 0.04, 0.07), 1.0 - smoothstep(0.0, 0.5, up));
          float nightA = uNight * 0.97;
          vec3 outc = mix(nightSky, col, alpha) + vec3(star);
          float outa = max(max(alpha, nightA), star);
          gl_FragColor = vec4(alpha + nightA > 0.0 ? outc : vec3(star), outa);
          #include <colorspace_fragment>
        }`,
    });
    this.clouds = new THREE.Mesh(new THREE.SphereGeometry(4000, 48, 24), mat);
    this.clouds.renderOrder = -1;
    this.clouds.frustumCulled = false;
    this.scene.add(this.clouds);
  }

  // ── rain streaks around the camera ──────────────────────────
  buildRain() {
    const N = 14000;
    const g = new THREE.BufferGeometry();
    const P = new Float32Array(N * 2 * 3), S = new Float32Array(N * 2);
    const rng = makeRng(9);
    for (let i = 0; i < N; i++) {
      const x = rng.signed() * 35, y = rng.next() * 30, z = rng.signed() * 35;
      P.set([x, y, z, x, y, z], i * 6);
      S[i * 2] = 0; S[i * 2 + 1] = 1;
    }
    g.setAttribute('position', new THREE.BufferAttribute(P, 3));
    g.setAttribute('tip', new THREE.BufferAttribute(S, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: windUniforms.uTime, uWindDir: windUniforms.uWindDir, uWind: windUniforms.uWind, uCam: { value: new THREE.Vector3() }, uAmount: { value: 0 }, uColor: { value: new THREE.Color(0.7, 0.75, 0.8) } },
      transparent: true, depthWrite: false,
      vertexShader: /* glsl */ `
        attribute float tip; uniform float uTime, uWind, uAmount; uniform vec2 uWindDir; uniform vec3 uCam; varying float vA;
        void main(){
          vec3 p = position;
          float speed = 9.0;
          p.y = mod(p.y - uTime * speed, 30.0);
          vec3 slant = vec3(uWindDir.x, 0.0, uWindDir.y) * uWind * 3.5;
          vec3 c = uCam; c.y = 0.0;
          vec3 wp = vec3(mod(p.x - c.x + 35.0, 70.0) - 35.0, p.y, mod(p.z - c.z + 35.0, 70.0) - 35.0) + vec3(c.x, uCam.y - 12.0, c.z);
          wp += slant * (p.y / 30.0);
          wp -= (vec3(0.0, -speed, 0.0) + slant) * 0.045 * tip;
          vA = (1.0 - tip * 0.7) * step(fract(position.x * 7.13), uAmount);
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }`,
      fragmentShader: `uniform vec3 uColor; varying float vA; void main(){ if (vA < 0.01) discard; gl_FragColor = vec4(uColor, 0.28 * vA); }`,
    });
    this.rain = new THREE.LineSegments(g, mat);
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    this.scene.add(this.rain);
  }

  buildGround() {
    const N = 512;
    const cv = document.createElement('canvas');
    cv.width = cv.height = N;
    const ctx = cv.getContext('2d');
    const rng = makeRng(77);
    ctx.fillStyle = '#5b6d2e';
    ctx.fillRect(0, 0, N, N);
    for (let i = 0; i < 9000; i++) {
      const x = rng.next() * N, y = rng.next() * N;
      const t = rng.next();
      ctx.fillStyle = t < 0.5 ? `rgba(80,100,40,0.5)` : t < 0.8 ? `rgba(110,124,58,0.5)` : `rgba(96,82,52,0.4)`;
      ctx.fillRect(x, y, 2 + rng.next() * 5, 2 + rng.next() * 5);
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(160, 160);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const g = new THREE.CircleGeometry(1500, 96);
    g.rotateX(-Math.PI / 2);
    this.ground = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex, roughness: 1, color: 0xd8d8d8 }));
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);
  }

  setGrass(on, count = 90000, radius = 42) {
    if (this.grass) {
      this.scene.remove(this.grass);
      this.grass.dispose();
      this.grass.geometry.dispose();
      this.grass.material.dispose();
      this.grass = null;
    }
    if (!on) return;
    const bg = new THREE.BufferGeometry();
    const P = [], UV = [];
    const segs = 3;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs, w = 0.035 * (1 - t);
      P.push(-w, t, 0, w, t, 0);
      UV.push(0, t, 1, t);
    }
    const I = [];
    for (let i = 0; i < segs; i++) { const a = i * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    bg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    bg.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
    bg.setIndex(I);
    bg.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: 0x6a8a36, roughness: 0.9, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      for (const k of ['uTime', 'uWind', 'uWindDir', 'uGust', 'uGustSpeed']) sh.uniforms[k] = windUniforms[k];
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uWind; uniform vec2 uWindDir; varying float vH;\n' + GUST_GLSL)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec3 ip = (modelMatrix * instanceMatrix * vec4(0.,0.,0.,1.)).xyz;
          float h = uv.y; vH = h;
          float w = sin(uTime * (2.2 + uWind) + ip.x * 0.35 + ip.z * 0.27) * 0.5 + 0.5;
          float gust = gustAt(ip.xz);
          vec3 wd = transpose(mat3(instanceMatrix)) * vec3(uWindDir.x, 0., uWindDir.y);
          transformed.xz += normalize(wd.xz) * h * h * (0.12 + 0.4 * w) * uWind * gust * 1.4;
          transformed.y -= h * h * 0.15 * uWind * gust * w;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vH;')
        .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= mix(vec3(0.35,0.4,0.25), vec3(1.15,1.12,0.85), vH);');
    };
    const mesh = new THREE.InstancedMesh(bg, mat, count);
    const rng = makeRng(5);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler();
    const tint = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const r = Math.pow(rng.next(), 0.62) * radius, a = rng.next() * Math.PI * 2;
      p.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      if (this.woodland && radius===16) p.y = this.woodland.elevation(p.x,p.z)-.01;
      e.set(rng.signed() * 0.25, rng.next() * Math.PI * 2, rng.signed() * 0.25);
      q.setFromEuler(e);
      const edge = 1 - Math.pow(r / radius, 3);
      const h = (0.12 + rng.next() * 0.3) * (0.25 + 0.75 * edge);
      s.set(1 + rng.next(), h, 1);
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
      tint.setHSL(0.2 + rng.signed() * 0.04, 0.45 + rng.next() * 0.2, 0.45 + rng.next() * 0.25);
      mesh.setColorAt(i, tint);
    }
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    this.grass = mesh;
    this.grassRadius = radius;
    this.scene.add(mesh);
  }

  // Keep the grass patch around what the camera looks at (snapped, so blades don't swim).
  followGrass(target) {
    if (!this.grass) return;
    const step = 8;
    this.grass.position.set(Math.round(target.x / step) * step, 0, Math.round(target.z / step) * step);
  }

  // ── conditions ──────────────────────────────────────────────
  // hours: 0–24 local solar time. Sun rises ~6:00 in the east, sets ~18:00.
  setConditions({ hours = this.hours, weather = this.weatherName, azOffset = this.azOffset } = {}) {
    this.hours = hours;
    this.weatherName = weather;
    this.azOffset = azOffset;
    const W = WEATHER[weather] || WEATHER.clear;
    this.W = W;
    const dayT = (hours - 6) / 12; // 0 sunrise, 1 sunset
    const elev = 72 * Math.sin(Math.PI * dayT); // negative at night
    const az = 90 - dayT * 180 + azOffset; // east → south → west (sky convention)
    this.sunElev = elev;
    this.sunAz = az;
    const sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - elev), THREE.MathUtils.degToRad(az));
    // night: the moon takes over the directional light
    const night = 1 - smooth(-6, 2, elev);
    this.night = night;
    const moonDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - 42), THREE.MathUtils.degToRad(az + 160));
    const lightDir = elev > -1 ? sunDir.clone() : moonDir;
    this.sunDir = lightDir;
    this.trueSunDir = sunDir;

    const sk = this.sky.material.uniforms;
    sk.sunPosition.value.copy(sunDir);
    sk.rayleigh.value = W.rayleigh * (1 - 0.8 * night);
    // Sky r188 fixes the reference turbidity at 2.
    sk.mieCoefficient.value = W.mie * W.turbidity / 2;
    for (const k of ['sunPosition', 'rayleigh', 'mieCoefficient', 'mieDirectionalG'])
      this.envSky.material.uniforms[k].value = sk[k].value;

    // Linear RGB. Cloud cover softens the warm cast of the low sun.
    const low = smooth(40, 0, elev);
    const warmth = low * (1 - W.cover * W.cover);
    sk.skyGain.value.setRGB(.34, .43, .56)
      .lerp(new THREE.Color(.69, .41, .24), warmth)
      .lerp(new THREE.Color(1, 1, 1), night);
    const sunCol = new THREE.Color(1, .91, .77).lerp(new THREE.Color(1, .45, .14), warmth)
      .lerp(new THREE.Color(.91, .95, 1), W.cover * W.cover);
    const moonCol = new THREE.Color(0.55, 0.65, 0.95);
    const daylight = smooth(-4, 6, elev);
    const lightCol = elev > -1 ? sunCol : moonCol;
    let I = elev > -1 ? 3.4 * (1 + .27 * warmth) * smooth(-1, 10, elev) : 0.8 * smooth(-1, -8, elev);
    I *= elev > -1 ? W.sun : Math.max(0.15, W.sun * 1.5);
    this.sun.color.copy(lightCol);
    this.sun.intensity = I;
    this.sun.shadow.intensity = W.shadow;
    // ambient: sky dome
    // Low sunlight needs some diffuse sky fill on the shaded side of the tree.
    const hemiI = (0.22 + (0.55 + .32 * warmth) * daylight) * W.hemi * (1 - 0.55 * night);
    this.hemi.intensity = hemiI;
    this.hemiBase = hemiI;
    this.hemi.color.set(0xcadaf2).lerp(new THREE.Color(0xffc9a0), low * 0.4 * daylight).lerp(new THREE.Color(0x2a3a66), night);
    this.hemi.groundColor.set(0x726044).lerp(new THREE.Color(0x0c0e14), night);
    // fog
    const fogc = new THREE.Color(W.fogTint).lerp(new THREE.Color(0xe0a878), low * 0.55 * daylight * (1 - W.dark));
    fogc.multiplyScalar(0.12 + 0.88 * daylight).lerp(new THREE.Color(0x0a0f1a), night * 0.8);
    this.fog.color.copy(fogc);
    this.fog.density = W.fog;
    this.baseFogDensity = W.fog;
    this.exposureMul = 1 + night * 1.4 + (W.dark > 0.5 ? 0.25 : 0);

    // clouds
    const cu = this.clouds.material.uniforms;
    cu.uSunDir.value.copy(sunDir);
    cu.uSunCol.value.copy(sunCol).multiplyScalar(daylight);
    cu.uCover.value = W.cover;
    cu.uDark.value = W.dark;
    cu.uNight.value = night;
    cu.uFogColor.value.copy(fogc);
    cu.uAmb.value.copy(this.hemi.color).multiplyScalar(0.35 + 0.5 * daylight).multiplyScalar(1 - 0.85 * night);
    
    // rain
    this.rain.visible = W.rain > 0;
    this.rain.material.uniforms.uAmount.value = W.rain;
    this.rain.material.uniforms.uColor.value.set(0.7, 0.75, 0.8).multiplyScalar(0.25 + 0.75 * daylight);

    windUniforms.uSunColor.value.copy(lightCol).multiplyScalar(I / 3.4);
    this.shared.uSunDir.value.copy(lightDir);
    this.shared.uSunColor.value.copy(lightCol).multiplyScalar(I * 0.33 * W.shadow + I * 0.12);
    this.shared.uSky.value.copy(this.hemi.color).multiplyScalar(hemiI * 0.42);
    this.shared.uGround.value.copy(this.hemi.groundColor).multiplyScalar(hemiI * 0.42);
    this.shared.uFogColor.value.copy(fogc);
    this.envDirty = true;
  }

  // compatibility with the old single-tree sliders
  setSun(elev, az) {
    const hrs = 6 + (Math.asin(Math.max(-1, Math.min(1, elev / 72))) / Math.PI) * 12;
    this.setConditions({ hours: hrs, azOffset: az - (90 - ((hrs - 6) / 12) * 180) });
  }

  fitShadow(center, radius) {
    this.shadowCenter = center.clone();
    this.shadowRadius = radius;
    this.placeShadow();
  }

  placeShadow() {
    const c = this.shadowCenter || new THREE.Vector3();
    const radius = this.shadowRadius || 20;
    this.sun.position.copy(c).addScaledVector(this.sunDir, radius * 3);
    this.sun.target.position.copy(c);
    const cam = this.sun.shadow.camera;
    cam.left = -radius; cam.right = radius; cam.top = radius; cam.bottom = -radius;
    cam.near = radius * 0.5; cam.far = radius * 6;
    cam.updateProjectionMatrix();
  }

  update(camera, dt = 0.016) {
    this.placeShadow();
    // lightning
    if (this.W.lightning) {
      this.nextFlash -= dt;
      if (this.nextFlash < 0) { this.flash = 1; this.nextFlash = 3 + Math.random() * 9; this.flashDouble = Math.random() < 0.5 ? 0.18 : -1; }
      if (this.flashDouble > 0) { this.flashDouble -= dt; if (this.flashDouble <= 0) this.flash = 0.8; }
    }
    this.flash = Math.max(0, this.flash - dt * 4.5);
    const f = this.flash * this.flash;
    this.clouds.material.uniforms.uFlash.value = f;
    this.lightningBoost = f;
    this.hemi.intensity = this.hemiBase + f * 3.5;
    this.clouds.position.copy(camera.position);
    this.rain.material.uniforms.uCam.value.copy(camera.position);
    this.envTimer -= dt;
    if (this.envDirty && this.envTimer <= 0) {
      this.envDirty = false;
      this.envTimer = 0.4;
      if (this.envRT) this.envRT.dispose();
      this.envRT = this.pmrem.fromScene(this.envScene, 0, 0.1, 1000);
      this.scene.environment = this.envRT.texture;
    }
    // The hemisphere supplies diffuse fill. The clear-sky PMREM is especially
    // bright in heavy haze and cannot represent the opaque cloud layer.
    const skyFill = .058 - .033 * this.W.cover + (this.weatherName === 'overcast' ? .018 : 0);
    this.scene.environmentIntensity = THREE.MathUtils.lerp(skyFill, .009 * this.W.hemi, this.night);
    windUniforms.uSunDirView.value.copy(this.sunDir).transformDirection(camera.matrixWorldInverse);
    this.shared.uFogDensity.value = this.fog.density;
  }
}
