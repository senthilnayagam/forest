// Linear HDR scene, depth-based contact shading and light scattering. The
// fullscreen pass is the only place that applies ACES and the display transfer.
import * as T from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

export const effectLabels = {
  scans:'Scanned surfaces', hdri:'Forest HDRI', shadows:'Sun shadows',
  haze:'Distance haze', ao:'Contact AO', rays:'Light shafts', bloom:'Highlight bloom', grade:'Colour grade',
};

export function defaults(low = false) {
  return {scans:true, hdri:!low, shadows:true, haze:true, ao:!low, rays:!low,
    bloom:false, grade:!low, cascades:!low, quality:low?'Low':'Adaptive'};
}

const fragmentShader = /* glsl */ `
varying vec2 vUv;
uniform sampler2D beauty, depthMap;
uniform highp sampler2DShadow sunMap;
uniform mat4 inverseP, world, lightSpace;
uniform vec2 pixel;
uniform vec3 sunlight, sunDir;
uniform float density;
uniform bool ao, rays, grade, bloom, cascaded;
vec3 reconstruct(vec2 uv) {
  vec4 p = inverseP * vec4(uv*2.-1.,texture2D(depthMap,uv).r*2.-1.,1.);
  return p.xyz/p.w;
}
float jitter() {
  return fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
}
// Use the shorter derivative on each axis to avoid crossing leaf silhouettes.
float occlusion(vec3 p) {
  vec3 a = reconstruct(vUv+vec2(pixel.x,0))-p;
  vec3 b = p-reconstruct(vUv-vec2(pixel.x,0));
  vec3 c = reconstruct(vUv+vec2(0,pixel.y))-p;
  vec3 d = p-reconstruct(vUv-vec2(0,pixel.y));
  vec3 n = normalize(cross(abs(a.z)<abs(b.z)?a:b,abs(c.z)<abs(d.z)?c:d));
  float radius = clamp(-p.z*.035,.07,.85);
  float angle = jitter()*6.283;
  vec2 dir = vec2(cos(angle),sin(angle));
  float sum = 0.;
  for (int i=0;i<12;i++) {
    float t = (float(i)+1.)/12.;
    vec2 uv = vUv + dir*t*radius/(-2.*p.z*vec2(inverseP[0][0],inverseP[1][1]));
    vec3 delta = reconstruct(uv)-p;
    float r = length(delta);
    sum += max(0.,dot(n,delta)/max(r,.0001)-.12)*(1.-smoothstep(.1*radius,radius,r));
    dir = mat2(-.737,.676,-.676,-.737)*dir;
  }
  return 1.-min(.42,sum*.15);
}
vec3 scatter(vec3 eyeRay) {
  float dist = min(length(eyeRay),85.);
  vec3 dir = normalize(eyeRay);
  vec3 start = (lightSpace*vec4(world[3].xyz,1.)).xyz;
  vec3 stepRay = mat3(lightSpace)*dir*dist/24.;
  vec3 q = start + stepRay*jitter();
  float lit = 0.;
  for (int i=0;i<24;i++,q+=stepRay) {
    if (all(greaterThan(q,vec3(cascaded?.5:0.,0.,0.))) && all(lessThan(q,vec3(1.))))
      lit += texture(sunMap,q);
  }
  float phase = .14 + pow(max(dot(dir,sunDir),0.),6.);
  return sunlight*phase*(1.-exp(-density*dist))*lit/24.;
}
void main(){
  vec3 p = reconstruct(vUv);
  vec4 color = texture2D(beauty,vUv);
  if (ao && -p.z<100.) color.rgb *= occlusion(p);
  if (rays) color.rgb += scatter(mat3(world)*p);
  if (bloom) {
    vec3 glow = vec3(0.);
    for(int i=0;i<16;i++) {
      float a = float(i)*2.4;
      vec3 s = texture2D(beauty,vUv+vec2(cos(a),sin(a))*pixel*(1.+float(i)*.64)).rgb;
      glow += clamp(s-1.3,0.,3.);
    }
    color.rgb += glow*.004;
  }
  if (grade) {
    float y = dot(color.rgb,vec3(.2126,.7152,.0722));
    color.rgb = mix(vec3(y),color.rgb,.89)*mix(vec3(.96,1.,1.09),vec3(1.04,1.,.96),smoothstep(.03,.6,y));
  }
  gl_FragColor=color;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function finish(renderer,scene,env,invalidate) {
  const sun = new SunLight();
  sun.shadow.camera.far = 130;
  sun.shadow.mapSize.set(2048,2048);
  sun.shadow.normalBias = .035;
  sun.shadow.bias = -.00018;
  sun.shadow.radius = 2;
  scene.add(sun);
  sun.visible = false;
  const supported = renderer.extensions.has('EXT_color_buffer_float');
  const target = new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,
    depthTexture:new T.DepthTexture(1,1), samples:Math.min(4,renderer.capabilities.maxSamples)});
  const uniforms = {};
  const quad = new FullScreenQuad(new T.ShaderMaterial({
    uniforms,depthTest:false,depthWrite:false,fragmentShader,
    vertexShader:'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
  }));
  const size = new T.Vector2(), pixel = new T.Vector2(), sunlight = new T.Color();
  let hdr, requested = false;
  function render(camera, fx, large = false) {
    const resolution = fx.quality==='Low' ? 1024 : Math.min(4096,renderer.capabilities.maxTextureSize);
    if (env.sun.shadow.mapSize.x !== resolution) {
      env.sun.shadow.dispose();
      env.sun.shadow.map = null;
      env.sun.shadow.mapSize.setScalar(resolution);
    }
    const cascade = large && fx.cascades && fx.shadows;
    sun.visible = cascade;
    env.sun.visible = !cascade;
    env.sun.castShadow = fx.shadows;
    if (cascade) {
      sun.position.copy(env.sunDir);
      sun.color.copy(env.sun.color);
      sun.intensity = env.sun.intensity;
      sun.castShadow = true;
      sun.shadow.intensity = env.sun.shadow.intensity;
    }
    scene.fog = fx.haze ? env.fog : null;
    env.shared.uFogDensity.value = fx.haze ? env.fog.density : 0;
    if (fx.hdri && !requested) {
      requested = true;
      new HDRLoader().load('./surfaces/forest_slope_hdri.hdr', texture=>{
        hdr = env.pmrem.fromEquirectangular(texture);
        texture.dispose();
        invalidate?.();
      },undefined,()=>console.warn('Forest HDRI unavailable, using procedural sky'));
    }
    scene.environment = env.envRT?.texture ?? null;
    if (fx.hdri && hdr && env.sunElev>0) {
      scene.environment = hdr.texture;
      scene.environmentIntensity = (.14+.28*T.MathUtils.smoothstep(env.sunElev,0,12))*env.W.hemi;
    }
    const rays = fx.rays && fx.shadows && env.sunElev>0 && env.W.sun>.1;
    if (!supported || !(fx.ao || rays || fx.grade || fx.bloom)) {
      renderer.render(scene,camera);
      return;
    }
    renderer.getDrawingBufferSize(size);
    // Keep 4K stills within a reasonable attachment budget.
    const samples = Math.min(size.x*size.y>8000000 ? 2 : 4,renderer.capabilities.maxSamples);
    if (target.samples !== samples) { target.dispose(); target.samples = samples; }
    target.setSize(size.x,size.y);
    renderer.setRenderTarget(target);
    try { renderer.render(scene,camera); }
    finally { renderer.setRenderTarget(null); }
    const shadow = cascade ? sun.shadow : env.sun.shadow;
    const values = {
      beauty:target.texture, depthMap:target.depthTexture, inverseP:camera.projectionMatrixInverse,
      world:camera.matrixWorld, pixel:pixel.set(1/size.x,1/size.y),
      cascaded:cascade, ao:fx.ao, rays, grade:fx.grade, bloom:fx.bloom,
      sunMap:shadow.map?.depthTexture ?? null, lightSpace:cascade ? shadow.getMatrix(1) : shadow.matrix,
      sunDir:env.sunDir, sunlight:sunlight.copy(env.sun.color).multiplyScalar(env.sun.intensity*.085),
      density:env.fog.density,
    };
    for (const [key,value] of Object.entries(values)) (uniforms[key] ??= {}).value = value;
    quad.render(renderer);
  }
  return render;
}
