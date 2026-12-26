# Forest: a procedural tree generator in three.js

A browser tree generator modelled on the EZ-Tree Pro feature list. Trees are grown by a light-driven simulation rather than drawn from fixed rules. Tree geometry, foliage, terrain and weather are procedural. The browser layers local bark and soil scans over generated textures and supports HDR environment lighting. See the [rendering guide](RENDERING.md) for controls, effect limits and credits.

**Live demo:** https://senthilnayagam.github.io/forest/ (rebuilt by GitHub Actions on every push to `main`)

The demo opens on a canopy flyover of a tropical rainforest. The bar at the bottom switches forest type (rainforest, Indian mixed, Himalayan, coastal Kerala, arid Rajasthan) or to a single tree with the full generator panel, and sets the time of day (dawn to night, or a running day cycle), the sky (clear, haze, mist, overcast, rain, thunderstorm) and the wind (still, slow breeze, fast breeze, gale). Add `?mode=Tree` or `?species=mango` to open straight on a single tree, and `&view=Clearing` to start the forest from the ground.

The **🌾 Plants & farms** tab has a plants garden — labelled beds of grasses (doob, kans, lemongrass, napier, fountain grass), herbs (tulsi, mint, aloe vera, marigold, turmeric), shrubs (hibiscus, bougainvillea, jasmine, oleander, lantana) and field crops — and whole farms of one crop: wheat, rice paddy, sugarcane, maize, pearl millet, mustard in bloom, cotton, sunflower and chilli, with wheat, rice and the others shown ripe or green. You can fly over the crop, walk the rows or stand at the field's edge. Links: `?mode=garden`, `?crop=rice&stage=green`.

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # static build in dist/
```

## Realism Lab species library

All 68 presets have reference photos, cinematic foliage and model export. Search the library by common name, botanical name or preset key. General presets such as pine use a representative species. Select a photo credit for the original Commons file and licence. The gallery uses resized thumbnails of the credited images.

The Lab scores 71 approximate silhouettes across 42 presets. Use the reference menu above the photo to switch between specimens. Each selection drives the score and five-seed comparison. For other views, use **Draw outline** on a complete subject or **Change photo** to load your own full-tree reference.

## Realism Lab seasons

Use **Season** to preview spring growth, summer foliage, autumn shedding or winter branches. The fruit and flower switches are independent where supported. Dimmed controls indicate unavailable features for that preset or season. Choose Gulmohar in autumn to try all three switches, or Maple for a stronger autumn colour change.

**Falling leaves** controls airborne motion independently of wind. The animation starts disabled when the browser requests reduced motion. The seasonal canopy and ground litter remain when you turn off motion. Static model exports exclude drifting leaves. Lab URLs and saved presets retain seasonal choices. See [seasonal foliage](SEASONAL_FOLIAGE.md) for the design.

## Realism Lab exports

Open `realism.html`, choose a tree, adjust the seed and detail, then select **Export**. The files use the current Lab model in metres, Y up. Frame your preferred view first because the camera influences which sprays receive extra blades.

- **Tree (GLB)** embeds the meshes, vertex colours, bark maps and leaf atlas. This is the recommended option for Blender or another Three.js scene.
- **Tree with ground (GLB)** includes a local terrain patch and the available surface roots, grass, stones, leaf litter and twigs, even if the floor is hidden in the preview. The distant hills are omitted.
- **OBJ + MTL + textures (ZIP)** contains the tree only. Extract the files together. OBJ support for vertex colours, normal maps, roughness and two-sided foliage varies by importer.
- **Texture maps (ZIP)** contains bark colour and normals, leaf colour with alpha and a separate opacity mask. Cinematic detail adds the bark roughness map. Use sRGB for colour and non-colour data for the other maps.
- **4K image (PNG)** captures the lit view.

Model exports are static. The Lab's procedural wind, shader-only leaf veins and translucency, sky and lighting are not baked into them. Save a JSON preset to keep editing the tree in the Lab.

## Screensaver

`?saver=1` turns the app into a screensaver: no interface, a slow playlist of forest and farm flyovers with the sun moving through the day, the odd rainy scene, and a 30 fps cap. On macOS it is also packaged as a real `.saver` that runs fully offline:

```bash
npm run saver:mac:install   # needs Node + Xcode Command Line Tools
```

Then System Settings → Screen Saver → Other → Forest. See [screensaver/mac/README.md](screensaver/mac/README.md) for the playlist options and known macOS issues.

## Command line: generate trees as local files

The same generator runs in Node without a browser, and writes GLB (or OBJ with PNG textures) files you can drop into Blender, Unreal, Unity or any glTF viewer. It needs Node 18+ and nothing beyond `npm install`.

```bash
npm run forest -- list                                  # species keys and names
npm run forest -- gen mango --age 40 --seed 7           # → trees/mango_7_40y.glb
npm run forest -- gen banyan peepal --lods all --json   # one GLB per tree with LOD0–3 (MSFT_lod), plus stats
npm run forest -- gen raintree --lods split             # one GLB per LOD: raintree_1234_60y_lod0.glb … lod3
npm run forest -- gen coconut --count 5 --format obj    # five coconuts, OBJ + MTL + PNG
npm run forest -- gen --all --age 30 --out exports/     # every species (about a minute)
npm run forest -- gen hibiscus bougainvillea            # shrubs use the tree generator too
npm run forest -- plant wheat rice sugarcane            # grasses, herbs and crops (vertex-coloured GLB)
npm run forest -- plant wheat --stage green --format obj
```

Or link it once with `npm link` and call `forest gen …` directly. Options: `--age 1–100`, `--seed`, `--count`, `--season spring|summer|autumn|winter`, `--lods 0|1|2|3|all|split`, `--tris <n>` (cap the full-detail mesh), `--format glb|obj`, `--tex <px>`, `--no-leaves`, `--no-fruit`, `--out <dir>`, `--json`. Bark and leaves are the same procedural textures as the web app; a small built-in software canvas (`cli/canvas2d.mjs`) draws the leaf atlases, so there are no native dependencies.

### LODs in exported files

`--lods all` writes one GLB. Only LOD0 is in the scene; LOD1–3 are linked to it with the [`MSFT_lod`](https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Vendor/MSFT_lod) extension, and `extras.MSFT_screencoverage` gives the switch points (LOD1 at 1.6 tree heights, LOD2 at 3.5, LOD3 at 7, for a 60° view). Viewers and engines that don't read `MSFT_lod` (Blender, most web viewers) show just the full-detail tree instead of four overlapping copies; Babylon.js and Unity glTFast switch levels. If your engine wants separate meshes, use `--lods split` for one file per LOD. OBJ has no way to mark LODs, so with `--format obj` both `all` and `split` write one file per LOD. The web app's "GLB (all LODs)" export uses the same `MSFT_lod` layout.

Each LOD keeps the crown's outline: twigs too thin for the triangle budget are replaced by a single straight 3-sided stub (6 triangles) reaching to the far end of what grew there, and their leaves and fruit are moved onto the nearest drawn wood, so nothing floats at low detail.

Bark albedo averages 0.1–0.2 linear for most species (birch, arjuna, eucalyptus and poplar are lighter), as physically based renderers expect.

## Tests

```bash
npm test             # about 25 s
FOREST_TEST_ALL=1 npm test   # every species, including those outside the default sample of 13
npm run test:golden  # after an intended change to full-detail meshes
```

The tests check that the full-detail (LOD0) mesh of every species still matches `test/golden/lod0-<arch>.json` (the growth simulation magnifies last-bit floating-point differences, so x64 and Apple Silicon keep separate hashes), that LOD1–3 stay within 15% of their triangle targets, that every leaf stem sits within 0.5 m of bark at every LOD, that bark albedo isn't too dark, and the CLI's argument checks and GLB LOD layout. They run on GitHub Actions for every push and pull request.

URL options: `?species=maple&age=80&seed=42&season=autumn&grass=0&mode=Jungle&hours=17.5&weather=storm&wind=gale&cycle=1`

## Indian trees

There are 20 Indian species in the single-tree dropdown, each with its own branching, bark, leaves and (where it has them) fruit or flowers:

- **Mango:** dense dome, lanceolate leaves with bronze new flush, hanging mangoes
- **Jamun:** pale bark, purple fruit
- **Neem:** pinnate, serrated leaflets
- **Peepal:** heart-shaped leaves with a drip tip, a huge spreading crown, buttresses
- **Sal** and **Teak:** tall straight trunks; teak has very large leaves
- **Arjuna:** white bark, buttresses
- **Tamarind:** feathery pinnate leaves, brown pods
- **Gulmohar:** umbrella crown, red-orange blooms, pods
- **Palash:** orange claw-shaped flowers, trifoliate leaves
- **Kadam:** tiered horizontal branches, golden flower balls
- **Ashoka (Polyalthia):** a narrow weeping column
- **Bael:** trifoliate leaves, round fruit
- **Amla:** fine pinnate leaves, gooseberries
- **Curry tree** and **Sandalwood:** small trees
- **Moringa:** feathery leaves, long drumstick pods
- **Coconut palm:** curved trunk, pinnate fronds, coconuts
- **Palmyra palm:** straight dark trunk, fan leaves
- **Bamboo:** a clump of arching, segmented culms

More Indian species:

- **Banyan:** aerial roots drop from the limbs. Some hang as strands; the others reach the ground and become pillar trunks that don't sway.
- **Jackfruit:** fruit grows on the trunk.
- **Amaltas:** hanging yellow flower chains.
- **Semal:** red cup flowers and tiered branches.
- **Deodar** and **Chir pine.**
- **Eucalyptus:** peeling white bark.
- **Babool:** yellow puffballs.
- **Khejri, Mahua, Shisham.**
- **Casuarina:** drooping strands.
- **Jacaranda:** purple flowers.
- **Champa:** white flowers on thick branches.
- **Guava:** peeling copper bark.
- **Litchi, Cashew.**
- **Ashoka (Saraca asoca):** orange flowers.
- **Rhododendron (Buransh).**
- **Himalayan oak (Banj).**
- **Rubber.**
- **Tea:** a clipped, flat-topped bush.
- **Coffee:** red cherries.
- **Mangrove:** stilt roots.
- **Date palm.**
- **Areca palm.**
- **Banana:** torn paddle leaves and a hanging bunch.
- **Papaya:** lobed leaves on long stalks, fruit on the stem.
- **Rain tree (Samanea saman):** a huge flat umbrella, far wider than tall, with bipinnate leaves, pink puff flowers and dark pods. It is also the rain tree in the rainforest and coastal scenes.
- **Pungam (Pongamia):** a low, dense crown of drooping branches, glossy pinnate leaves, lilac flowers and short woody pods.
- **Indian almond (Badam, Terminalia catappa):** pagoda tiers of horizontal branches, big obovate leaves (some turning red) and almond fruit.
- **Copper pod (Peltophorum):** an open umbrella crown, fine bipinnate leaves, yellow flower spikes and rust-red pods.

**Leaves → Show fruit / pods** turns fruit on or off.

## Jungle and conditions

**Jungle → Forest type** offers five scenes:

- **Tropical rainforest**
- **Indian mixed forest**
- **Himalayan hills:** deodar, chir pine, banj oak and rhododendron
- **Coastal Kerala:** coconut and areca groves with jackfruit, mango, cashew, rubber, casuarina, mangrove, Indian almond, rain trees, banana, papaya, coffee and bamboo
- **Arid Rajasthan:** khejri, babool, neem, banyan, shisham, palash and date palms

The Indian mixed forest has:
- tall trees: banyan, semal, sal, teak, peepal, arjuna and tamarind
- a canopy of mango, jackfruit, jamun, neem, mahua, kadam, gulmohar, amaltas, palash, bael, ashoka, pungam and copper pod
- coconut and palmyra palms, and bamboo clumps
- curry, amla, moringa, sandalwood and banana in the understory

It grows 32 variants, which takes about 50 s.


Set **Conditions → Scene → Jungle**, or press **🌴 Enter jungle**. It grows 14 tree variants (about 20 s) and scatters them as a layered rainforest:

- emergent kapoks with big buttress roots
- a canopy of figs, rain trees and red-flowering flame trees
- three ages of palms
- kapok, fig and palm saplings in the understory
- ground ferns
- a clearing in the middle

Each variant has its own LODs and baked impostors, and every instance picks its level by distance each frame.

- **Time of day:** 0–24 h. The sun rises in the east and turns amber near the horizon; the night is lit by a cool moon under stars. **▶ Run day cycle** animates it at a chosen speed (hours per minute).
- **Weather:** clear, hazy/humid, morning mist, overcast (full cloud deck, soft shadows), rain, and thunderstorm (rain streaks and lightning flashes). Each one sets the sky, clouds, fog, the balance of sun and sky light, and shadow strength, and picks a matching wind.
- **Wind:** the calm, breeze, windy, gale and storm presets set strength, gustiness and gust speed. Gust fronts travel downwind across the landscape, so you can watch a gust roll through the canopy and the grass. Trees respond according to their height and how flexible their branches are, and palm fronds whip the most.
- **Cameras:** clearing, forest edge, forest floor, aerial, and a canopy flyover.

## Features

| EZ-Tree Pro feature | Here |
|---|---|
| 12 species, each with its own bark, leaves and branching | 16 species. Tropical: kapok, ficus, palm, fern (palms and ferns use a dedicated frond generator). Temperate: oak, birch, pine, spruce, poplar, willow, maple, beech, cypress, acacia, cherry, olive. Each species sets its bud arrangement (alternate, opposite, two-ranked or whorled), its growth habit, a procedural bark generator and a leaf, needle or scale sprig atlas. |
| Growth modelled on real trees: leaves and branches grow where there is light and thin out in shade | A self-organising bud simulation (after Palubicki et al. 2009). Each bud casts a shadow pyramid into a voxel grid, and a coarse sky-occlusion grid darkens the inner and lower crown. Light is summed down to the root, then vigor is shared back up with apical dominance (Borchert–Honda). Shoots bend toward light, upward (gravitropism) or downward (droop). Shaded branches are shed, which produces clear trunks and hollow crown interiors on its own. Leaves only appear on lit, young twigs. |
| Age slider, from sapling to a 100-year-old tree | 1–100 years. Ages share the same random stream, so a given seed grows into the same tree. The **▶ Grow time-lapse** button plays the growth. |
| Aesthetic controls | limbs, branch angle, droop, flattening, upward growth, light seeking, canopy irregularity, gnarliness, twist, lean, self-pruning, canopy shade, vigor, shoot length, bud arrangement, thickness, taper, root flare and buttresses, bark style, tint, scale and relief, leaf shape, colour, variation, size, density, droop, light needed, season |
| Seed for endless variations | Seed field and 🎲 button |
| Automatic LODs tuned to triangle targets | LOD 1–3 each have a target triangle count. A binary search on a single quality value trades radial segments, thin-branch culling, path decimation and leaf thinning (with size compensation) to land under the target. |
| Baked impostors for distant forests | The tree is rendered from 8–24 directions into albedo and normal atlases. At runtime a camera-facing quad blends the two nearest views and relights them with the current sun. |
| Real-time preview with sun, sky, shadows, grass and wind | Physical sky with image-based lighting, a sun you can move, soft shadows, about 90k instanced grass blades, and a three-level wind shader (trunk sway, branch sway, leaf flutter) that also drives the shadows. Leaves are translucent when backlit. |
| Assets are yours | Export a GLB of the shown LOD or of all LODs (LOD1–3 linked to LOD0 with `MSFT_lod`, switch distances in `extras`), a transparent PNG, the impostor atlases with their JSON layout, and presets as JSON. |

Extras: a forest preview (up to 3000 instanced trees, each switching between LODs and impostors by distance), seasons (spring blossom on cherry, autumn colours, bare winter branches), and preset save and load.

One deliberate difference: EZ-Tree Pro requires WebGPU. This version uses WebGL2, so it runs in any current browser.

## Layout

- `src/growth.js`: the simulation (pure JS, runs in `growth.worker.js`)
- `src/species.js`: the 68 tree species presets (every value is also a slider default); grasses, herbs, shrubs and crops are in `src/plants.js`
- `src/mesher.js`: tubes with parallel-transport frames, root flare, leaf cards, LOD search
- `src/textures.js`: tileable procedural bark (albedo and normal) and leaf atlases
- `src/wind.js`: wind and translucency patches for the standard materials
- `src/impostor.js`: impostor baking and the impostor shader
- `src/forest.js`: the instanced forest with LOD and impostor switching
- `src/jungle.js`: jungle variants, layered scatter and per-variant instancing
- `src/environment.js`: sky, sun, shadows, ground and grass
- `src/main.js`: the app, UI (lil-gui) and exports

Console helper: `__tree` (for example `__tree.setSpecies('willow')` or `__tree.setView('Impostor')`).

## Tree physics

Enable **Tree physics** in Realism Lab or open the generator's **Tree physics** folder to try static bending. Adjust gravity, wood density, stiffness, leaf and fruit weight, and rain saturation. Save the preset to retain your settings. Static exports bake the pose at every detail level.

```sh
npm run forest -- gen mango --physics --reinforcement 70 --rain 75 --fruit-mass 1.5 --lods all --json --out trees
```

Density and stiffness follow the selected species. Growth reinforcement thickens mature, loaded woody branches. Set it to zero for bending alone.

See [Tree physics](TREE_PHYSICS.md) for model assumptions and limitations. CLI physics options also enable the solver individually. Existing commands without physics options keep the original tree shape.
