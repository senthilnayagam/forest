# Tree physics for Forest and Realism Lab

**Plan · 25 December 2026 · Static weight and bending implemented**

## Goal

Make the weight of wood, leaves, fruit and retained water visible in the shape of a tree. Start with a side-by-side test of the same mature tree at the same seed, with and without gravity. Look for loaded tips that sag, supporting limbs that retain their shape and a trunk that stays anchored.

Use a shared `src/tree-physics.js` module for the interactive generator, CLI and Realism Lab. Calculate static deformation once during generation and bake it into exported geometry. Keep dynamic wind on the GPU.

## First approximation

Treat each branch as connected, tapering beam segments. Use metres, kilograms, seconds and pascals. For a straight, horizontal cantilever with a fixed base, constant radius and a uniformly distributed transverse load, the small-deflection Euler–Bernoulli model predicts

$$
I = \frac{\pi r^4}{4}, \qquad \delta_{tip} = \frac{w L^4}{8 E I}.
$$

Here, \(r\) is radius, \(I\) is the second moment of area, \(w\) is force per unit length, \(L\) is length and \(E\) is Young’s modulus. At fixed load per metre, doubling length gives 16 times the deflection and doubling radius reduces it to one sixteenth. Wood self-weight also changes with radius.

Use this simple case to test the solver. A real tree has curved, tapered limbs, point loads and multiple supports. Compute bending moments from each load’s position and direction. A vertical stem under its own centred weight should not bend sideways. Treat large bending, permanent growth adaptation and failure as separate problems.

## Generation sequence

1. Grow the undeformed skeleton and retain it for repeatable comparisons.
2. Estimate each segment’s wood mass from tapered volume and wood density. Place foliage, fruit and water loads at their attachment points independently of rendering detail.
3. Traverse from tips to roots, accumulating forces and moments. Include the lever arm from each child to its parent. Avoid counting descendant loads twice.
4. Estimate curvature from bending moment and local stiffness. Apply any growth reinforcement to a separate radius profile and recompute affected masses.
5. Traverse outward from the anchored trunk, rotating connected segments and their attachments together. Limit extreme rotations and flag cases outside the small-deflection approximation.
6. Generate bark, branch joints, leaves, fruit and roots from the posed skeleton. Use the same pose for every level of detail and export.
7. Apply animated wind around the baked pose. Keep wet surface appearance independent of the mechanical load from rain.

## Species to check first

| Preset | Visual target |
|---|---|
| Banyan | Horizontal limbs sag between supports. Grounded aerial roots carry load while hanging roots remain free. |
| Mango | Dense foliage and fruit pull down the outer limbs. |
| Coconut | A flexible trunk supports curved fronds with heavier ends. |
| Neem | Fine shoots flex more than the main scaffold. |
| Rain tree | A broad canopy retains strong horizontal limbs with lower tips. |
| Bamboo | Bending spreads along the segmented culm. |
| Banana | Large leaf blades arch under their own weight. Treat tearing separately. |
| Gulmohar | Spreading branches retain the broad crown while tips sag. |
| Jackfruit | Heavy fruit loads the trunk and major branches at actual attachment points. |
| Pine | Lower boughs droop while the central leader stays upright. |

## Proposed Realism Lab controls

These are starting values for visual experiments. Calibrate species properties against references before enabling physics by default across the generator.

| Control | Initial setting |
|---|---|
| Static physics | On in the experimental Lab comparison, with an off switch |
| Gravity | 9.81 m/s² |
| Wood density | Species preset in kg/m³ |
| Wood stiffness | Species preset in Pa |
| Leaf mass multiplier | 1.0 |
| Fruit load | 0% |
| Rain saturation | 0% |
| Structural reinforcement | 70% |
| Branch flexibility | 100% |
| Permanent deformation | 20% in the growth experiment, zero for elastic tests |
| Branch breakage | Off |
| Stress overlay | Off, with green, yellow and red bands and a labelled scale |

## Implementation order

| Phase | Deliverable | Priority |
|---|---|---|
| 1 | Wood mass, gravity, elastic bending and an on/off comparison | Critical |
| 2 | Leaf mass and fruit attachment loads | Critical |
| 3 | Species-specific density and stiffness with documented sources | High |
| 4 | Reinforcement, growth stress and permanent curvature | High |
| 5 | Wind response, asymmetric growth and rain loading | High |
| 6 | Grounded aerial root supports and optional branch failure | Medium |
| 7 | Stress heatmap and load inspection tools | Medium |

## Acceptance checks

- With physics disabled, reproduce existing seeded geometry. Repeated builds must never accumulate sag.
- Check a horizontal cantilever against the analytical result. Test zero gravity, vertical stems, asymmetric loads and branches carrying several children.
- Preserve branch connections, trunk anchoring and fruit placement. Check ground intersections, especially for banyan roots.
- Compare identical seeds, ages, cameras and lighting across all 68 presets. Inspect both front and side views. Use silhouette overlap as one diagnostic alongside visual review.
- Confirm CLI and browser exports retain the same pose. Compare build time, memory and frame rate against the existing baseline.

## First implementation

The generator, Realism Lab and tree CLI now share an opt-in static solver. The default remains off to preserve existing seeded trees. Enable **Tree physics** in the Lab or **Weight and bending** in the generator. The Lab reports approximate above-ground mass excluding appended roots and the maximum vertical drop of a skeleton joint. Use the same species, seed and settings to compare the two poses.

The solver counts leaf sprays and fruit at full detail, assigns estimated masses at their supporting nodes and accumulates forces and moments from the tips inward. It uses a tapered wood volume and a representative circular section per segment. Rain increases foliage load. Each branch rotates about its posed parent, with rotations smoothly limited above 0.05 radians toward a maximum of 0.14 radians. Paths to grounded prop roots stay rigid. All mesh levels share a single pose.

### Materials and growth

All 68 presets supply a density in kg/m³ and stiffness in GPa. Manual values take priority. Unknown species use 650 kg/m³ and 8 GPa. Nine starting pairs use dried timber figures from The Wood Database. Generic species use a representative variety.

[mango](https://www.wood-database.com/mango/), [teak](https://www.wood-database.com/teak/), [hard maple](https://www.wood-database.com/hard-maple/), [english oak](https://www.wood-database.com/english-oak/), [scots pine](https://www.wood-database.com/scots-pine/), [norway spruce](https://www.wood-database.com/norway-spruce/), [silver birch](https://www.wood-database.com/silver-birch/), [blue gum](https://www.wood-database.com/blue-gum/), [european beech](https://www.wood-database.com/european-beech/).

The remaining presets use visual estimates. Living branches vary with moisture, age and grain. Treat the mass and deflection readouts as approximations.

Growth reinforcement defaults to 70% when physics is enabled. The solver estimates a target radius using a 4 MPa bending stress reference and increases the response over six growth seasons. At full strength the local increase is capped at 35%, then propagated toward the base to keep parents at least as thick as their children. Mass and bending are recalculated once. Setting reinforcement to zero retains bending alone. This is a static response to current loads, including rain, with no persistent growth history.

Palms, bamboo and other plants using the palm generator skip secondary thickening. Fronds follow procedural curves and their weight acts at the crown. Dynamic wind response, flexible root reactions, branch failure and stress overlays remain future work.
