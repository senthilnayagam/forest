// Wind (trunk sway, branch sway, leaf flutter) and leaf translucency,
// patched into three's standard materials so lighting & shadows still work.
import * as THREE from 'three';

export const windUniforms = {
  uTime: { value: 0 },
  uWind: { value: 0.35 },
  uWindDir: { value: new THREE.Vector2(1, 0.3).normalize() },
  uTreeH: { value: 15 },
  uGust: { value: 0.35 },
  uGustSpeed: { value: 6 },
  uSunDirView: { value: new THREE.Vector3(0, 1, 0) },
  uSunColor: { value: new THREE.Color(1, 0.95, 0.85) },
  uTransl: { value: 0.45 },
};

// Gust fronts: bands of stronger wind that travel downwind across the
// landscape, so you can watch a gust roll through the canopy.
export const GUST_GLSL = /* glsl */ `
uniform float uGust;
uniform float uGustSpeed;
float gustAt(vec2 xz) {
  vec2 wd = uWindDir;
  float along = dot(xz, wd);
  float across = dot(xz, vec2(-wd.y, wd.x));
  float k = 0.07;
  float ph = along * k - uTime * uGustSpeed * k + sin(across * 0.035 + uTime * 0.05) * 1.6;
  float g = pow(0.5 + 0.5 * sin(ph), 3.0);
  float g2 = pow(0.5 + 0.5 * sin(along * 0.023 - uTime * uGustSpeed * 0.023 + across * 0.02), 2.0);
  return max(0.15, 1.0 + uGust * (1.8 * g + 0.8 * g2 - 0.7));
}
`;

const WIND_VERT = /* glsl */ `
attribute vec4 wind;
uniform float uTime;
uniform float uWind;
uniform vec2 uWindDir;
uniform float uTreeH;
${GUST_GLSL}
vec3 windOffset(vec3 p, vec4 w, vec3 origin, mat3 rot) {
  float ph = dot(origin.xz, vec2(0.13, 0.21));
  float s = uWind * gustAt(origin.xz + p.xz);
  float fq = 1.0 + 0.5 * uWind;
  float h = max(p.y, 0.0) / max(uTreeH, 1.0);
  vec3 dir = normalize(transpose(rot) * vec3(uWindDir.x, 0.0, uWindDir.y));
  // whole tree leans with the gust and rocks at a slow, height-dependent rate
  float rock = sin(uTime * fq * 6.0 / (2.0 + sqrt(uTreeH)) + ph);
  // Negative flutter marks packed fruit and the fruit end of its stalk.
  // Apply the same invertible shear to all bodies of this tree. Relative
  // branch phases would otherwise push nearby fruit through one another.
  vec3 off = dir * (h * h) * s * uTreeH * 0.018 * (1.0 + 0.35 * rock);
  float sway = 0.55 * sin(uTime * 1.7 * fq + w.y + ph) + 0.45 * sin(uTime * 2.9 * fq + w.y * 1.3 + ph);
  off += (dir * (0.55 + 0.45 * sway) + vec3(0.0, sway * 0.22, 0.0)) * w.x * s * 0.45;
  vec3 fl = vec3(sin(uTime * 9.0 * fq + w.w), cos(uTime * 7.3 * fq + w.w * 1.3), sin(uTime * 8.1 * fq + w.w * 1.7));
  if (w.z < 0.0) {
    vec3 packedOffset = dir * p.y * uWind * gustAt(origin.xz) * .018 * (1.0 + .35 * rock);
    return mix(off, packedOffset, -w.z);
  }
  off += fl * w.z * s * 0.05;
  return off;
}
`;

function windOrigin() {
  return /* glsl */ `
#ifdef USE_INSTANCING
  vec3 wOrigin = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  mat3 wRot = mat3(modelMatrix) * mat3(instanceMatrix);
#else
  vec3 wOrigin = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  mat3 wRot = mat3(modelMatrix);
#endif
  wRot[0] = normalize(wRot[0]); wRot[1] = normalize(wRot[1]); wRot[2] = normalize(wRot[2]);
  transformed += windOffset(transformed, wind, wOrigin, wRot);
`;
}

// LOD cross-fade. Instanced forests give each instance an aFade value:
//   0 = fully drawn (also what meshes without the attribute read),
//   a > 0 = drawn where the screen-space dither < a,
//   a < 0 = drawn where the dither >= 1 + a (the complementary pattern).
// Two LOD levels drawn with a and -(1 - a) tile the screen exactly, so a tree
// dissolves from one level into the next instead of popping.
export const FADE_VERT = /* glsl */ `
attribute float aFade;
varying float vFade;
`;
export const FADE_FRAG_DECL = /* glsl */ `
varying float vFade;
float fadeDither(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;
export const FADE_FRAG = /* glsl */ `
if (vFade != 0.0) {
  float dth = fadeDither(gl_FragCoord.xy);
  if (vFade > 0.0 ? dth >= vFade : dth < 1.0 + vFade) discard;
}
`;

export function patchWind(material, { leaf = false, treeH = null } = {}) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, windUniforms);
    if (treeH) shader.uniforms.uTreeH = treeH;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + WIND_VERT + FADE_VERT)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + windOrigin() + '\nvFade = aFade;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FADE_FRAG_DECL)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n' + FADE_FRAG);
    if (leaf && shader.fragmentShader.includes('#include <lights_fragment_end>')) {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uSunDirView;\nuniform vec3 uSunColor;\nuniform float uTransl;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          // The underside has a paler, less saturated cuticle.
          if (!gl_FrontFacing) diffuseColor.rgb *= vec3(1.18, 1.10, 1.30);`)
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
  {
    vec3 Vd = normalize(-vViewPosition);
    // Broad amber transmission at grazing angles, reduced on shaded leaves.
    float back = pow(max(dot(Vd, -uSunDirView), 0.0), 3.0);
    float tissue = smoothstep(0.015, 0.27, diffuseColor.g);
    float thru = max(dot(-normal, uSunDirView), 0.0) * 0.5;
    reflectedLight.directDiffuse += diffuseColor.rgb * uSunColor * uTransl * (back * 1.25 + thru) * mix(0.55, 1.24, tissue) * vec3(1.23, 1.0, 0.68);
  }`,
        );
    }
  };
  material.customProgramCacheKey = () => (leaf ? 'wind-leaf' : 'wind');
  return material;
}

export function windDepthMaterial(map, treeH = null) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: map || null, alphaTest: map ? 0.5 : 0 });
  patchWind(m, { treeH });
  m.customProgramCacheKey = () => 'wind-depth' + (map ? '-a' : '');
  return m;
}
