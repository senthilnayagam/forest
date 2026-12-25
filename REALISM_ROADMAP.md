# Forest realism roadmap · 25 December 2026

## Goal and baseline

Build a locally reproducible film environment workflow alongside the interactive generator and CLI. The last whole-tree review averaged 6.2/10 for 68 presets. The aspirational target is 8.5–9 for cinematic work. These are subjective judgments. An image metric alone cannot establish realism.

| Benchmark | Review | Goal |
| --- | ---: | ---: |
| Banyan | 7.5 | 9.5 |
| Coconut | 7.5 | 9.5 |
| Mango | 7.5 | 9 |
| Neem | 6.5 | 9 |
| Banana | 6 | 9 |
| Bamboo | 7 | 9 |
| Tamarind | 7 | 9 |
| Palmyra | 6.5 | 9.5 |
| Rain tree | 8 | 9.5 |
| Teak | 6.5 | 9 |

## Phases and acceptance checks

1. **References and evaluation.** Build realism.html with a real photograph, live tree, camera angles, sliders, comparison score and reusable presets. Target 20–50 licensed photographs per species covering multiple ages, profiles, bark, roots, branch junctions, leaves, flowers and fruits. Record photographer, licence and source. Compare silhouettes and proportions under controlled framing. Evaluate embeddings and calibrate against human reviews on held-out photos.
2. **Structure.** Add taper, irregular cross-sections, branch collars, secondary growth, asymmetric crowns, age variation, dead limbs and roots that meet terrain. Prioritise banyan supports, heavy mango branches, open neem, ringed coconut, layered banana stems and jointed bamboo. Check multiple seeds, ages and trunk close-ups.
3. **Foliage.** Build curved blades with petioles, veins, variation, front/back shading, translucency, imperfections and flutter. Starting shot ranges are 0–5 m for individual detailed leaves, 5–15 m simplified leaves, 15–40 m curved sprays, 40–100 m cards and beyond 100 m impostors. Tune by projected size and measure transitions, attachment and triangle cost.
4. **Materials.** Develop bark albedo, normal, roughness, displacement, ambient occlusion, moss and wetness. Collect original, colour-calibrated local bark photography in Chennai. Keep procedural fallbacks and inspect seams at several scales.
5. **Lighting.** Evaluate HDR environments, transmission, contact shadows, ambient occlusion, cascaded shadows, atmospheric haze, light shafts, temporal antialiasing, depth of field and indirect illumination. Preserve WebGL preview and night/weather behaviour.
6. **Ecosystem.** Add uneven ground, soil, roots, fallen leaves, stones, sticks, grasses, shrubs, fungi, wet patches and saplings. Use slope, moisture, shade and obstacle masks. Evaluate integration with Birds.
7. **Output.** Keep interactive speed, profile large scenes, evaluate WebGPU and offline path tracing, and verify repeatable high-resolution film plates and exported assets before extending the changes to all remaining species.

## Proposed human rating weights

Silhouette 20%, canopy distribution 15%, branch architecture 15%, leaf appearance 15%, trunk and bark 10%, botanical proportions 10%, lighting and materials 10%, natural imperfections 5%. Keep any automated proxy separate from this rating. Compare identical seeds, ages, camera and lighting, save approved presets, then test new seeds and other views. Preserve the real-time LOD budgets, CLI exports, screensaver and regression suite.

## First implementation and verification

Run `npm run dev` and open `/realism.html` on the printed local URL. The generator's bottom bar also links to the lab. Use `?species=tamarind&seed=1234` for a reproducible starting point. Save a lab JSON preset for all structure sliders and scene settings. Camera, custom photos and annotations stay outside the preset. The lab imports only supported controls for all 68 presets.

- One credited Wikimedia Commons image per preset is bundled under `public/references/`. See `manifest.json` for authors, sources and licensing. The searchable gallery uses reduced thumbnails. Botanical names identify representative plants for general presets such as oak and pine. The 22 original outlines and 49 additional photo pairs in `reference-outlines/` enable silhouette comparison for 42 presets. Partial or group shots are useful for appearance but should be replaced with a full-tree photo for scoring. Choose Change photo and Draw outline, then trace the outer edge including the trunk base and finish. Uploaded photos stay in browser memory. Redrawing a bundled outline saves it to local browser storage.
- The match measures area overlap of horizontal envelopes across 96 rows from a fixed front view. Five-seed search compares the selected seed and four successors. Gaps within the canopy and colour are ignored. A sparse crown can score well. Perspective, occlusion and tracing affect results.
- Cinematic detail adds sculpted bark, branch junctions, stem rings, close foliage geometry and larger procedural texture maps. The lab has independent lighting, exposure, bark relief and wetness, wind, orbit, forest floor and portrait controls. Ground includes undulations, surface roots for broadleaf species, instanced grass, litter, stones and twigs. PNG export preserves the live framing with a 3,840-pixel long edge.
- Browser checks covered all ten benchmark models, five-seed search, outline visibility, camera close-up, lighting, PNG download and JSON round-trip. A test tamarind export measured 3840 × 3607. Reloading its saved parameters reproduced 17.0 m, 352,748 tree triangles and 75% silhouette overlap. The later fuller broadleaf defaults have different counts. The production build and 39 tests passed with `FOREST_TEST_ALL=1 npm test`.
- Remaining work includes broader licensed reference sets, calibrated human ratings, field-scanned materials, foliage LOD transitions, lighting studies, species-specific tuning, offline path tracing and larger forest benchmarks. The new detail is confined to the lab pending review. No new subjective rating has been assigned.

## Proposed tree physics

See [Tree physics for Forest and Realism Lab](TREE_PHYSICS.md) for the gravity model, species examples, controls, implementation phases and acceptance checks.

## Seasonal appearance

See [Seasonal foliage, flowers and fruit](SEASONAL_FOLIAGE.md) for the Realism Lab controls, visual behaviour and checks.
