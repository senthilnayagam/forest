# Forest leaf inspection · 25 December 2026

## Results

The 68 standard presets averaged **5.22/10** for close-up foliage. Seventeen scored below 5. The ten cinematic variants averaged **6.65/10**. For those same ten species, the standard mean was **5.75/10**. The gallery is saved locally in tree_review/leaves/Leaves.html with its images and scores. It is excluded from Git.

These are subjective visual ratings of the sampled foliage, separate from the earlier trunk and crown ratings. I considered shape and placement of leaflets, volume from the side, surface detail, repetition and visible joins. A 4 means obvious cutouts or attachment defects, 6 reads well at moderate distance but reveals shortcuts close up, and 8 would hold up as an isolated foreground subject. Botanical accuracy was not independently calibrated against photographs.

### What to address first

1. **Attachment.** A static 2 cm proximity check of every leaf card or frond base found 162 of 539,538 anchors farther than 2 cm from the nearest wood triangle. Three directional ray checks indicated that 139 of these were embedded. The other 23 are possible external gaps. Standard bamboo had nine, cashew four and copperpod one. The same nine bamboo candidates appear in the cinematic run. A base point is not the entire stalk, so these are candidates for inspection rather than confirmed floating leaves.
2. **Texture gaps.** At a 50% opacity cutoff, 12 standard presets have a narrow blank strip at the bottom centre of all three primary spray tiles. The first visible pixel is 1.17–1.37% of the tile height above the base. In src/textures.js, several stems start at 0.98 of the tile height. Bael, palash and rubber also draw outer stems offset from the common anchor. Check these at close range and with mipmaps. The fourth cell may contain flowers, so it is excluded from the foliage gap count.
3. **Shape and depth.** Sixty standard presets use four vertices for each foliage spray. A curled or twisted rectangle still leaves neighbouring blades on one surface. Front and reverse views reuse the same artwork. Cypress shows a particularly regular ladder pattern. Kapok uses the ficus shape. Acacia, gulmohar, babool, khejri, jacaranda and copperpod have closely related branching patterns. Prioritise distinct silhouettes and individually folded leaflets.
4. **Cinematic coverage.** The extra geometry in src/cinematic-leaves.js sits over the original cards. The 7,200 blade budget reaches only 514 of 22,961 tamarind sprays and 900 of 28,452 rain tree sprays. A detailed sample can therefore look better than a randomly chosen part of the tree. Prioritise blades near the camera and review overlap before raising the budget.
5. **Motion.** The base of a standard card uses an extra 0.15 bend weight in src/mesher.js. Verify relative stem motion under wind in a separate animated test. This review measured static attachments only.

## Method

Full detail, summer, seed 1234. Age 45 except areca 25, fern 8, tea, coffee and bamboo 12, papaya and banana 5. Each gallery entry shows an actual isolated textured spray or frond from opposite sides, an oblique view with nearby wood and all four texture cells. Lighting is controlled for visibility, with the key light moved to illuminate each face. The two sides are relative to the mesh, not identified botanical upper and lower surfaces. One representative non-flower sample was reviewed per render. The cinematic samples were selected where additional detail exists. The edge image may crop the supporting branch.

All 78 sets passed finite attribute and valid index checks. The 13 existing canopy, cinematic leaf, frond and LOD tests passed, including the existing 0.5 m attachment tolerance. The stricter check used the actual closest point on triangles within a 2 cm search radius. For farther anchors, the orientation of the first intersection in three directions was used to screen out interior points. This heuristic cannot certify contact on folded or intersecting surfaces. Texture transparency was measured separately within 3.5% of the centreline on either side. Counts refer to sprays and fronds, not individual painted leaflets.

## Standard presets

| Preset | Score / 10 | Sprays or fronds | Added detail | Possible external gaps | Visual finding |
|---|---:|---:|---:|---:|---|
| oak | 5.5 | 12751 | — | 0 | Rounded lobes read clearly, but equal spacing and a narrow card edge give the spray away. |
| birch | 6 | 9523 | — | 0 | Fine serrations and asymmetry help. The smallest blade looks compressed near the base. |
| pine | 5 | 5619 | — | 0 | Long needles have direction but form a flat brush. The central twig ends above the card base. |
| spruce | 5.5 | 8038 | — | 0 | Short needles frame a clear twig. Identical dark backs and a slight base gap remain. |
| poplar | 4 | 6925 | — | 0 | The sharply triangular blades look folded from paper. Side veins and softer margins would help. |
| willow | 6.5 | 13032 | — | 0 | Long tapered blades are distinctive. Alternating leaves sit on one plane. |
| maple | 4.5 | 5468 | — | 0 | Several crowded lobes merge. The silhouette clips against the texture boundary. |
| beech | 5.5 | 10869 | — | 0 | Margins are legible but the rounded blade shapes repeat across the spray. |
| cypress | 3.5 | 4279 | — | 0 | The scale spray has parallel ladder-like rows and cropped outer tips. |
| acacia | 5 | 5501 | — | 0 | Fine paired leaflets read at distance but the rows repeat and the stem starts above its anchor. |
| cherry | 5.5 | 4527 | — | 0 | A clean pointed tip and slight serrations, with little depth at the midrib. |
| olive | 6 | 3117 | — | 0 | Slender muted blades stand apart. Both sides use the same surface. |
| kapok | 4 | 10369 | — | 0 | A generic ficus spray hides the distinctive radiating leaflet arrangement. |
| ficus | 5 | 8917 | — | 0 | Broad dark blades overlap in nearly the same positions on every variant. |
| palm | 6.5 | 20 | — | 0 | Curved frond and tapered pinnae, with a visibly repetitive central strip. |
| fern | 5.5 | 14 | — | 0 | Convincing fern outline but the opposing pinnae form a very regular grid. |
| mango | 5.5 | 14527 | — | 0 | Bronze young leaves add interest. Mature blades are wide and flat in profile. |
| jamun | 5 | 7187 | — | 0 | Heavy overlapping tips give little separation between the dark blades. |
| coconut | 6.5 | 26 | — | 0 | Good arch and irregular tips. The individual leaflets are still part of one sheet. |
| palmyra | 6 | 28 | — | 0 | Pleated fan has depth but rigid rays and a broad flat petiole dominate. |
| neem | 5.5 | 8356 | — | 0 | Paired leaflets are distinct. The two main axes form a very symmetrical V. |
| peepal | 5 | 19521 | — | 0 | The tip is visible but foreshortened and the broad bases run together. |
| sal | 4.5 | 7516 | — | 0 | Crowded triangular blades obscure the stalk and veins. |
| gulmohar | 5 | 7700 | — | 0 | Fine branching but a repeated acacia-like silhouette and a short bare gap at the base. |
| ashoka | 6.5 | 12359 | — | 0 | Wavy, narrow margins are legible. Edge views show the common flat plane. |
| arjuna | 5 | 12846 | — | 0 | Rounded blades have some vein detail but a uniform surface and little depth. |
| curry | 5 | 852 | — | 0 | Two highly regular sprays make a dense V with overlapping leaflet pairs. |
| teak | 4.5 | 3587 | — | 0 | Large vein pattern is visible but the sampled shoot has a long empty central stalk. |
| sandalwood | 5.5 | 3715 | — | 0 | Pointed paired blades are clean, although broad and closely spaced. |
| tamarind | 5.5 | 17242 | — | 0 | Rows of small leaflets are legible but form a regular, flat V. |
| bamboo | 6.5 | 5958 | — | 9 | Narrow tapered blades read well. They need more independent bending. |
| amla | 5.5 | 3589 | — | 0 | Small opposite leaflets are visible, with repeated symmetric axes. |
| moringa | 5 | 2587 | — | 0 | Subdivided sprays show depth cues but the tiny discs and straight rows repeat. |
| bael | 4 | 3672 | — | 0 | Three stalks start at separate points along the texture bottom and crowded blades merge. |
| kadam | 4.5 | 3169 | — | 0 | Broad blades overlap. The blossom cell has a long transparent base. |
| palash | 4 | 3160 | — | 0 | The side stalks stop away from the centre and the large overlapping blades form one mass. |
| banyan | 5 | 18569 | — | 0 | Large, dark rounded blades merge and foreshorten when seen obliquely. |
| jackfruit | 5.5 | 5395 | — | 0 | A clear tip and some spacing, with a repeated waxy flat surface. |
| amaltas | 4.5 | 5482 | — | 0 | Crowded pairs form a block, with exposed thin stalk ends. |
| semal | 5 | 2529 | — | 0 | Long stalks and radiating blades read, but overlapping tips form a single heavy fan. |
| deodar | 5.5 | 11770 | — | 0 | Short needles are distinct but repeat along a flat axis with a small base gap. |
| chir | 5 | 5508 | — | 0 | The long needles form one plane. The twig texture starts above the base. |
| eucalyptus | 6.5 | 2322 | — | 0 | Long tapered blades and subdued colour read clearly. The shoot needs more twist. |
| babool | 4.5 | 5108 | — | 0 | Repeated fine ladder pattern. The blossom tile has a large transparent base. |
| khejri | 5 | 3878 | — | 0 | Regular acacia-like rows and a short gap below the stem. |
| mahua | 4.5 | 9611 | — | 0 | Rounded blades overlap enough to hide much of the branching. |
| shisham | 4.5 | 4751 | — | 0 | Thin stems nearly disappear between simplified geometric leaflets. |
| casuarina | 4.5 | 5748 | — | 0 | Long fine strands bunch into a stiff broom and stop short at the base. |
| jacaranda | 5 | 5961 | — | 0 | The fine rows repeat the same simple branching seen on several other presets. |
| frangipani | 5 | 685 | — | 0 | Wide overlapping blades and flat shading lack a convincing central fold. |
| guava | 5.5 | 2519 | — | 0 | Rounded shape and venation read, but leaves face much the same direction. |
| litchi | 5 | 5872 | — | 0 | The paired blades make regular tiers with little twist or surface variation. |
| cashew | 5 | 3889 | — | 4 | Broad rounded leaves crowd the main axis. The reverse is visually identical. |
| saraca | 5.5 | 3798 | — | 0 | Paired blades read well but are dense and symmetrical. |
| rhododendron | 4.5 | 2491 | — | 0 | Hard, overlapping silhouettes obscure individual stalks. |
| hoak | 5.5 | 13747 | — | 0 | Pale coloration and edge variation work, though the spray reads flat. |
| rubber | 4 | 4537 | — | 0 | Offset side stalks and merged terminal leaflets make the attachment ambiguous. |
| tea | 5.5 | 2036 | — | 0 | Toothed edges and alternating blades are clear but flat. |
| coffee | 4.5 | 1332 | — | 0 | Large, angular ripples give the edges a cut-paper look. |
| mangrove | 5 | 2556 | — | 0 | Simple rounded blades lack variation and waxy highlights. |
| raintree | 5.5 | 20741 | — | 0 | Broad feathered silhouette. Repeating parallel rows and a small base gap persist. |
| pungam | 5 | 7647 | — | 0 | Broad paired leaflets appear as tightly packed rows with straight stems. |
| badam | 5 | 3218 | — | 0 | Large tips overlap heavily. The old red leaf adds some variation. |
| copperpod | 5 | 13387 | — | 1 | Bright, regular rows repeat the same flat branching and short basal gap. |
| date | 6.5 | 30 | — | 0 | Arched frond with distinct tips, though closely spaced strips still line up. |
| areca | 6.5 | 10 | — | 0 | Slender and airy with a clear midrib. Leaflets stay in a shared plane. |
| banana | 7 | 9 | — | 0 | Blade curvature, midrib and tears read well. The lower stem is very thin. |
| papaya | 6.5 | 22 | — | 0 | Legible lobes and petiole, with evenly repeated radial segments. |
## Cinematic variants

| Preset | Score / 10 | Sprays or fronds | Added detail | Possible external gaps | Visual finding |
|---|---:|---:|---:|---:|---|
| neem | 6.5 | 11286 | 900 | 0 | Raised leaflets help the angled view, but they layer over an existing V-shaped spray. |
| raintree | 5.5 | 28452 | 900 | 0 | Fine rows dominate. Extra 3D leaflets cluster at the bottom of the textured spray. |
| coconut | 7.5 | 26 | 26 | 0 | Individual pinnae have real depth. Some tips double up against the underlying texture. |
| mango | 6.5 | 19051 | 3600 | 0 | Curved blades are visible on edge, with mixed blade widths and overlapping layers. |
| tamarind | 6.5 | 22961 | 514 | 0 | Small leaves give the lower stalk volume, but most of the V remains planar. |
| teak | 6.5 | 4909 | 3600 | 0 | The lower pair has real depth. The upper blade is still on a long thin stem. |
| banyan | 6 | 25134 | 3600 | 0 | Extra blades give depth but crowd the lower part of the already dense spray. |
| banana | 7.5 | 9 | 9 | 0 | Curved blade and raised veins read from the side. Tears remain very straight. |
| bamboo | 7 | 5958 | 3600 | 9 | Narrow tips work, though the added blades bunch near the base. |
| palmyra | 7 | 28 | 28 | 0 | Pleated rays have volume, with a dense centre and overlapping pointed tips. |

## Implementation follow-up

The scores above describe the original renders. The local comparison is in tree_review/updated/Compare.html. The Lab now uses a nine-vertex folded surface for each non-frond spray, with separate curved blades on selected cinematic sprays. The forest and ordinary exports retain the lighter four-vertex layout. At full detail, stems follow the smoothed wood path and inherit the interpolated branch sway at their base.

The repeat run at seed 1234 validated all 78 geometry sets. No blank strip remained at the centre base of the three primary foliage tiles for the non-frond presets. Of 539,538 static anchors, 150 were over 2 cm from the nearest bark triangle. All 150 had at least one ray indicating an interior point, leaving zero suspected exterior gaps under the same heuristic. This check does not guarantee contact in every wind pose or seed. The camera bias is applied on framing and after substantial manual camera moves, with part of the budget distributed around the crown for rotation.
