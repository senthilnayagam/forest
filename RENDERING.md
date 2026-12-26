# Forest rendering guide

Run `npm run dev` and use the printed address. Open **Render** from the forest toolbar or **Tree settings → Render** for a specimen. In the Realism Lab scroll down to **Scene**. Changes to Lab effects persist in saved JSON presets.

## Scenes worth checking

- `/?view=Forest%20floor&hours=9` opens the understory. Orbit to inspect the slope, ferns and contact shadows.
- `/?view=Clearing&weather=mist&hours=8` shows light scattering through the canopy. Shadows must be enabled for shafts.
- `/?species=mango&seed=1234` shows the main generator. Compare **Auto LOD** against explicit levels in the generator panel.
- `/realism.html?species=mango&seed=1234` shows the photo comparison. Choose **Trunk** and toggle **Scanned surfaces**, then try **Crown** and **Golden hour**.

## Fruit spacing

Open `/?species=banana&view=Fruit` or `/realism.html?species=jamun&view=Fruit`. A full fruiting specimen supplies camera targets for the **Fruit** close-up. Palm views look up from below the fronds.

The mesher preserves each sampled fruit's size and attachment count. It reserves the space around each body, moves crowded fruit horizontally to a clear position and extends the stalk to meet it. Banana fingers follow staggered hands along a central stalk. Fruit surfaces share a wind shear per tree. Stalks join this motion to the branch sway. Triangle estimates include the stalks.

Run `FOREST_TEST_ALL=1 node --test test/fruit-spacing.test.mjs` to check three ages and seeds for every fruiting preset. The tests check the bodies separately from supporting stalks and do not evaluate fruit against nearby leaves or other trees.

## Flower close-ups

Open `/realism.html?species=mango&season=spring&view=Flowers`. In the Lab, **Flowers** frames a flowering shoot and the flower checkbox controls visibility independently of fruit. In the generator, use **Leaves → Flowers** for seasonal, on or off modes and **Render → Flower close-up** to enable and frame a bloom.

All 22 flowering tree presets and five flowering shrubs use 3D blooms. The Garden camera menu offers hibiscus, jasmine, bougainvillea, oleander and lantana. Try `/?mode=garden&view=Jasmine`.

The generator checks proposed blooms against nearby branches, fruit, leaf surfaces, other blooms and supporting stalks. Crowded sites can produce fewer flowers. Petals occupy separate angular sectors. Jasmine has a raised inner ring. The rounded and brush-like heads on kadam, babool, litchi and rain tree use stamen clusters. The models approximate each plant's appearance and seasonal timing.

The flower mesh appears on the highest detail level, including nearby instanced forest and jungle trees and uncapped LOD 0 exports. Distant meshes and triangle-capped CLI exports omit individual blossoms. Leaf textures contain foliage only. Flowering meshes keep whole-tree wind sway with reduced independent flutter.

Run `node --test test/flowers.test.mjs` for the preset checks. They use triangle intersections in the static pose, including the cinematic leaf overlay. The test excludes the intended joint between the petal base and its supporting flower. It does not cover every seed, gust, neighbouring tree or camera position.

## Implemented

- The WebGL renderer uses Three.js r188. Procedural growth, branch taper, sculpted trunk relief, collars, stem rings, folded sprays and close blade geometry use the generator's metre scale. The full tree uses the detailed mesh up close. The forest budgets its variants separately. Leaf normal atlases follow individual painted blade outlines on supported broadleaf sprays.
- The mixed forest has multiscale noise terrain. Tree bases, grass and the walking camera sample the same triangles. The single-tree scene and Lab share hills, surface roots for compatible species, grass, bent twigs, litter and irregular stones.
- Instanced variants use seeded scale, orientation and leaf tint. The mixed forest uses distance thresholds, hysteresis, dithered LOD transitions and frustum rejection with a margin for shadow casters. Nearby ferns gain curved leaflet geometry. The skyline uses multi-angle bakes of those forest species.
- Standard PBR materials provide dielectric Fresnel response. Scanned diffuse, OpenGL normal, occlusion and roughness channels add detail over procedural bark and soil. Smooth and ringed stems retain their own patterns. Metalness stays zero on these organic surfaces.
- A prefiltered daylight HDR panorama provides image-based lighting. The procedural sky takes over at night or if the HDRI is disabled. Sun direction, colour, exposure, weather and sky change with the time of day. Large forest views use the r188 SunLight two-cascade shadow atlas. Specimens use fitted directional shadows. Both use PCF filtering.
- The renderer uses a linear half-float target with multisampling when post effects are active and supported. A fullscreen pass applies depth-based SSAO, shadow-sampled light scattering, optional highlight bloom, colour grading, ACES and display conversion. Without float colour support it renders directly with ACES. The existing rain, lightning, wind, leaf flutter and seasonal particles remain available.

## Approximations and limits

- The sun and sky are artist-calibrated. Hemisphere fill and environment lighting approximate indirect bounce. Reflections use the environment, which cannot reflect moving neighbours. Leaf transmission is a shading approximation. Screen-space AO estimates short-range contact darkening from visible depth.
- Distance fog uses exponential extinction. Shafts integrate 24 samples through a homogeneous medium using the shadow map, with the farther cascade in large scenes. The glow filter selects bright pixels and uses a small local kernel. None of these passes uses temporal history.
- Trees are procedural. Some foliage still uses textured sprays, and distant crowns use impostors. The bark and earth scans are generic. This is not a surveyed replica of each species. The flat farm beds and garden retain their original terrain.
- There is no WebGPU path, path tracing, parallax occlusion mapping, GPU block texture compression, depth of field, motion blur, glass, water or ripple simulation in this update. Surface variation comes from mesh displacement, normal maps and material layers. The supplied JPEGs reduce download size.
- Lab PNGs include the visible effects. GLB and texture exports retain the base procedural maps and available blade normals. Custom scan blending, atmosphere, live shadows, wind and post effects remain in the browser.

## Performance

**Adaptive** adjusts drawing resolution and forest LOD distance using two-second samples. **High** allows a pixel ratio up to 2. **Low** caps the main view at 0.8, shortens forest LOD distances, uses a 1024 shadow map and bypasses the scan layer, HDRI, cascades and post effects. Low overrides those switches until another quality is selected. Coarse pointers default to Low in the generator and lighter effect defaults in the Lab. Use `?quality=Low` for a reproducible lightweight launch.

Run `FOREST_TEST_ALL=1 npm test` and `npm run build` to check the code. Measure animation after the growing overlay clears. Compare the same viewport, render scale, time, camera and weather. Static Lab views redraw on demand, so enable wind or orbit when measuring. The HUD counts the principal tree LOD batches, excluding terrain, the distant ring, shadow draws and fullscreen passes.

## Bundled assets

The seven local files in `public/surfaces` come from [Poly Haven](https://polyhaven.com/license) under CC0. The application uses no external asset requests at runtime.

- [Bark Brown 02](https://polyhaven.com/a/bark_brown_02) by Rob Tuytel
- [Forest Ground 04](https://polyhaven.com/a/forest_ground_04) by Rob Tuytel with adjustments by Rico Cilliers
- [Forest Slope](https://polyhaven.com/a/forest_slope) by Andreas Mischok
