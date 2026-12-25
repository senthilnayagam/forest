import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene, PerspectiveCamera } from 'three';
import { Environment, WEATHER } from '../src/environment.js';

test('sunlight warms at low angles and the display sky stays separate from reflections', () => {
  // Skip canvas ground textures and GPU prefiltering in Node.
  class TestEnvironment extends Environment { buildGround() {} }
  const env = new TestEnvironment({}, new Scene());
  const camera = new PerspectiveCamera();
  const lighting = (hours, weather = 'clear') => {
    env.setConditions({hours, weather});
    env.envDirty = false;
    env.update(camera, 0);
    return { color: env.sun.color.clone(), direct: env.sun.intensity,
      fill: env.hemi.intensity, reflections: env.scene.environmentIntensity };
  };
  assert.match(env.sky.material.fragmentShader, /gl_FragColor.rgb \*= skyGain/);
  assert.equal(env.envSky.material.uniforms.showSunDisc.value, 0);
  assert.equal(env.sky.material.uniforms.showSunDisc.value, 1);
  const noon = lighting(12), low = lighting(17.2), cloud = lighting(11, 'overcast');
  assert.ok(low.color.r / low.color.b > noon.color.r / noon.color.b);
  assert.ok(cloud.direct < noon.direct && cloud.fill > noon.fill);
  assert.ok(cloud.reflections < noon.reflections);
  for (const weather of Object.keys(WEATHER)) {
    for (const hour of [0, 6, 9, 12, 17, 18, 21]) {
      const {color, direct, fill, reflections} = lighting(hour, weather);
      assert.ok([...color.toArray(), direct, fill, reflections].every(v => v >= 0 && Number.isFinite(v)));
    }
  }
  assert.deepEqual(lighting(12), noon);
});
