// Shared detail layers preserve the species palette and the exportable base maps.
import * as T from 'three';

const library = new Map();
export const scanned = { value:true };
export function surface(material, ground = false, invalidate) {
  const id = ground ? 'forest_ground_04' : 'bark_brown_02';
  if (!library.has(id)) {
    const ready = {value:false};
    const maps = {useScan:scanned, scanReady:ready};
    const loader = new T.TextureLoader();
    let loaded = 0;
    for (const [name,file] of Object.entries({scanColor:'Diffuse',scanNormal:'nor_gl',scanARM:'arm'})) {
      const tex = loader.load('./surfaces/'+id+'_'+file+'.jpg',()=>{
        if (++loaded === 3) { ready.value = true; invalidate?.(); }
      },undefined,()=>console.warn('Using procedural fallback for '+id));
      tex.wrapS = tex.wrapT = T.RepeatWrapping;
      tex.anisotropy = 4;
      if (name==='scanColor') tex.colorSpace = T.SRGBColorSpace;
      maps[name] = {value:tex};
    }
    library.set(id,maps);
  }
  const strength = {value:ground ? .86 : .62};
  const patch = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = ()=>key+id;
  material.onBeforeCompile = function(shader,renderer) {
    patch.call(this,shader,renderer);
    Object.assign(shader.uniforms,library.get(id),{scanStrength:strength});
    shader.vertexShader = 'varying vec3 localPoint;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nlocalPoint = position;');
    shader.fragmentShader = `
      uniform sampler2D scanColor, scanNormal, scanARM;
      uniform bool useScan, scanReady;
      uniform float scanStrength;
      varying vec3 localPoint;
    `+shader.fragmentShader.replace('#include <map_fragment>',`
      #include <map_fragment>
      vec2 st = ${ground ? 'localPoint.xz/3.15' : 'vMapUv'};
      float amount = (useScan && scanReady) ? scanStrength : 0.;
      vec3 arm = vec3(1.);
      if (amount>0.) {
        vec3 albedo = texture2D(scanColor,st).rgb;
        arm = texture2D(scanARM,st).rgb;
        ${ground ? `
          vec3 second = texture2D(scanColor,mat2(.81,.59,-.59,.81)*st*.57).rgb;
          float blend = .35+.22*sin(st.x*1.7+sin(st.y*2.3));
          albedo = mix(albedo,second,blend);
          diffuseColor.rgb = mix(diffuseColor.rgb,albedo*vec3(1.12,1.,.72)*(.21+4.6*diffuseColor.rgb),amount);
        ` : `
          // Fade micro-fissures on fine twigs and darken damp lower bark.
          amount *= 1.-smoothstep(.04,.25,length(fwidth(st)));
          vec3 baseTint = mix(diffuseColor.rgb,vec3(dot(diffuseColor.rgb,vec3(.4,.5,.1))),.24);
          diffuseColor.rgb = mix(diffuseColor.rgb,albedo*(.45+3.3*baseTint)*diffuse,amount);
          diffuseColor.rgb *= mix(vec3(.74,.81,.65),vec3(1.),smoothstep(0.,.8,localPoint.y));
        `}
      }
    `).replace('#include <roughnessmap_fragment>',`
      #include <roughnessmap_fragment>
      roughnessFactor *= mix(1.,arm.g,amount);
    `).replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      if (amount>0.) {
        vec3 detail = texture2D(scanNormal,st).xyz*2.-1.;
        ${ground ? `
          vec3 soilN = mat3(viewMatrix)*vec3(detail.x,0.,detail.y);
          normal = normalize(normal+amount*soilN);
        ` : `
          normal = normalize(mix(normal,normalize(tbn*vec3(detail.xy*normalScale,detail.z)),amount));
        `}
      }
    `).replace('#include <aomap_fragment>',`
      #include <aomap_fragment>
      reflectedLight.indirectDiffuse *= mix(1.,arm.r,amount);
    `);
  };
  return strength;
}

export function barkWeight(p) {
  if (p.form==='palm' || p.form==='bamboo' || p.name==='banana') return 0;
  return Math.min(.93, .85*p.bark.depth);
}
