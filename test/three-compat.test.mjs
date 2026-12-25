import test from 'node:test';
import assert from 'node:assert/strict';
import { MeshStandardMaterial, ShaderLib } from 'three';
import { patchWind, windDepthMaterial, windUniforms } from '../src/wind.js';

// Three.js can rename a shader chunk without breaking the build. In that case
// string replacement silently drops motion, shadow motion or backlighting.
test('wind and LOD fades patch both the visible and shadow shaders', () => {
  for (const [key, material] of [
    ['standard', patchWind(new MeshStandardMaterial(), { leaf: true })],
    ['depth', windDepthMaterial()],
  ]) {
    const shader = { ...ShaderLib[key], uniforms: {} };
    material.onBeforeCompile(shader);
    assert.equal(shader.uniforms.uTime, windUniforms.uTime);
    assert.match(shader.vertexShader, /transformed \+= windOffset/);
    assert.match(shader.vertexShader, /vFade = aFade/);
    assert.match(shader.fragmentShader, /fadeDither\(gl_FragCoord.xy\)/);
    if (key === 'standard') assert.match(shader.fragmentShader, /reflectedLight.directDiffuse \+= diffuseColor.rgb \* uSunColor/);
    material.dispose();
  }
});
