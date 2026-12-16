# Art direction & generation notes

**Clocked In** is a cozy low-poly 3D office. Walls, furniture, props,
characters, signage, and effects are procedural Three.js geometry. The one
imported 3D model is the RC car (see "Imported models" below). The only
generated raster art is the four role portraits, three seamless material
swatches, and one skyline plate used outside the office windows.

The art was generated and normalized locally with Pillow.

The Office is NBCUniversal IP. This is a private, unmonetized fan project.
The cast NPCs are deliberately **lookalike archetypes** rather than actor
likenesses — stylized
lookalikes keep the project shareable with a little less risk. The in-game
Dunder Mifflin lettering is rendered in code, not baked into the images.

The previous painted HD-2D pass is preserved on the `2d-diorama` git branch,
including its prompt notes and source assets.

## Source images (archived outside version control)

| Source | Used for |
| --- | --- |
| `art/source/portraits/player-manager.png` | The Boss — employee ID portrait |
| `art/source/portraits/player-assistant.png` | Assistant — employee ID portrait |
| `art/source/portraits/player-receptionist.png` | Reception — employee ID portrait |
| `art/source/portraits/player-sales.png` | Sales — employee ID portrait |
| `art/source/textures/carpet.png` | Bullpen carpet tile |
| `art/source/textures/wood.png` | Desks, reception, Michael's floor |
| `art/source/textures/wall.png` | Painted office walls |
| `art/source/textures/sky.png` | Scranton skyline outside the windows |

## Imported models

| File | Used for | Source | License |
| --- | --- | --- | --- |
| `client/public/assets/models/rc-car.glb` | Every RC car: the player's car and two rivals in the Office RC Grand Prix, plus the car parked on the pit stand | ["Sports Car" by Quaternius on Poly Pizza](https://poly.pizza/m/1mkmFkAz5v) | Public Domain (CC0) |

The file is downloaded unmodified. `client/src/game/three/rcCar.ts` loads it
during startup and adapts it to the office at runtime:

- **Facing and scale.** The model faces +Z and is about four units long. It is
  turned to face -Z, the direction the race drives, scaled to 0.36 units, and
  set down with its tyres on y = 0 and the origin between the axles.
- **Rig.** The shell is its own group so it can roll in corners while the
  wheels stay level. The front wheels get steering pivots. The model joins the
  rear tyres into one part, so they share a pivot on their axle and spin
  together.
- **Materials.** The shell is the paint and is recoloured per car: teal for the
  player, orange and red for the rivals. The lamps are made emissive.
- **Antenna.** A thin whip antenna with an orange tip is added in code. It is
  the detail that reads as "radio controlled" rather than "toy car".

Each car built from the model owns its geometry and materials, so the activity
and floor disposers can free them like any other mesh.

To swap in a different model, replace the file and update the part patterns,
material names, and antenna mount in `rcCar.ts`. The model needs separate
wheel parts for its wheels to spin and steer.

## Prompts

### Role portraits

A single consistent portrait direction, one generation per role. The model was
asked for a waist-up character portrait lit like a low-poly game's character
select screen, with no text or logos.

> Waist-up character portrait for a cozy low-poly 3D office game, rendered like
> a modern stylized 3D animated film. [CHARACTER]. Soft key light from the upper
> left, warm rim light, simple dark studio background, gentle smile, looking at
> the camera. Smooth stylized skin, clean shapes, slightly oversized head,
> appealing and friendly, not photorealistic. Centered bust, room above the
> hair, no props, no text, no logos, no watermark.

Character descriptions:

| File | Character |
| --- | --- |
| `player-manager.png` | Mid-40s Black woman, short natural curls, burgundy blazer over a cream blouse, small gold necklace and earrings, confident half-smile |
| `player-assistant.png` | Early-30s South Asian man, thick black glasses, mustard knit sweater vest, light blue shirt, patterned navy tie, neat side part, earnest expression |
| `player-receptionist.png` | Mid-20s woman, voluminous curly auburn hair, teal blazer over a white blouse, small gold pin, warm open smile |
| `player-sales.png` | Early-30s Latino man, wavy dark hair, light blue dress shirt with the collar open, loosened navy tie, easy amused smile |

The portraits are cropped to 512×512 with the eyeline near the upper third and
exported as WebP for the roster and lobby role picker.

### Material swatches

Each material was generated as a flat, evenly lit square so it could be mirrored
into a seamless 512 px tile. Prompts asked for **no perspective, no shadows, no
objects, no text**.

> Seamless game texture swatch of [MATERIAL], straight-on top-down view, flat
> even lighting, fills the entire square frame edge to edge, no perspective, no
> shadows, no objects, no text, no watermark. Cozy 2005 American office
> palette.

| File | Material |
| --- | --- |
| `carpet.png` | Dense blue-gray commercial loop carpet with a subtle woven diamond pattern |
| `wood.png` | Warm medium walnut veneer with fine straight grain |
| `wall.png` | Warm off-white painted drywall with a faint roller stipple |

### Skyline plate

> Wide 2:1 painted view of downtown Scranton, Pennsylvania at golden hour, seen
> from a mid-rise office window. Low-rise brick downtown, a few taller buildings,
> autumn trees, distant hills, warm orange sky with soft clouds. Stylized
> painterly 3D game backdrop, no people, no text, no logos, no watermark.

The plate is cropped to 1024×512 and sits behind the north windows, with the
office's own window frames and mullions modeled in front of it.

## Processing pipeline

The source generations were processed into the committed runtime WebP assets
under `client/public/assets` and `client/public/cards/game`:

1. **Portraits** — cropped to 512×512 busts with `ImageOps.fit`, centered on
   the face, and exported as WebP at quality 91.
2. **Textures** — each swatch is resized to 512×512, mirrored into a 2×2 block,
   and scaled back down so opposite edges match. Exported as WebP at quality 92
   and repeated with `RepeatWrapping` in Three.js.
3. **Sky** — cropped to 1024×512 and exported as a WebP window plate.
4. **Cards** — resized to 512×768 (plus 256×384 thumbnails for the back and
   starter cards) and exported as WebP at quality 86.

Everything else is code:

- `client/src/game/three/buildOffice.ts` — floors, cutaway walls, glass
  partitions, cubicles, furniture, reception, break room, lighting, dust.
- `client/src/game/three/officeAssets.ts` — material library plus procedural
  canvas textures for the reception sign, wall clock, posters, whiteboards,
  rugs, and vending machine.
- `client/src/game/three/Avatar3D.ts` — box-built coworkers with outfits,
  hair, glasses, walk/idle motion, emotes, and speech bubbles.
- `client/src/game/three/avatarConfigs.ts` — palette and outfit definitions for
  the four roles and four NPCs.
- `client/src/game/three/rcCar.ts` — loads the imported RC car model and rigs it
  for the race and the pit display.

## Source files

The full-resolution source generations and asset build script are archived
outside version control; only the optimized runtime assets are committed. The
3D geometry itself is procedural TypeScript in `client/src/game/three`.
