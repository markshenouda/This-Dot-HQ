# Art direction & generation notes

**Clocked In** is a fixed-camera HD-2D office diorama: one painted 1672×941
plate for the office, painterly character sprites on top, and a React HUD.
The art was generated
and then normalized locally with Pillow.

The Office is NBCUniversal IP. This is a private, unmonetized fan project.
The cast NPCs are deliberately **lookalike archetypes** rather than actor
likenesses — stylized
lookalikes keep the project shareable with a little less risk. The in-game
Dunder Mifflin lettering is rendered in code, not baked into the images.

## Source images

| Source | Used for |
| --- | --- |
| `art/source/style/keyart.png` | Lobby hero background |
| `art/source/style/office-gameplay.png` | In-game office plate / world background |
| `art/source/style/office-mood.png` | Style bible and layout reference |
| `art/source/characters/*-sheet.png` | 2×2 character turnarounds |
| `art/source/props/coffee-cart.png` | The one added prop (magenta key) |
| `art/source/props/copier.png` | Future prop / reference (not currently placed) |

## Prompts

Every prompt used a consistent painterly, warm, slightly shabby 2005 office
direction. The key art and mood plate were used as image references for later
generations.

### Lobby key art

> Key art for a cozy multiplayer office RPG, wide 16:9. Painterly HD-2D
> illustration of a 2005 paper company office bullpen at golden hour, viewed
> from a 3/4 top-down angle like a stage diorama. A middle-aged regional manager
> in a gray suit proudly holds a coffee mug in the middle of the bullpen; a
> stern beet-farming assistant manager in a mustard yellow shirt glares from his
> desk; a warm receptionist with a ponytail smiles behind the reception desk; a
> tall salesman in a blue shirt leans on a cubicle wall. Stacks of paper, CRT
> monitors, gray cubicle walls, beige walls, venetian blinds casting long warm
> light shafts, dust motes, a paper airplane mid-flight. Painterly HD-2D video
> game art, semi-realistic stylized proportions, soft brushwork, warm amber and
> muted teal palette, beige walls, gray patterned carpet, walnut wood, cinematic
> lighting, soft ambient shadows, subtle bloom, depth of field, subtle vignette.
> No pixel art, no text, no logos, no watermark.

### Gameplay plate

> Wide 16:9 HD-2D top-down diorama game environment of a 2005 Scranton paper
> company office, designed as a playable level with a large open carpeted central
> floor and clear wide walkways for characters. The camera looks north from a
> slightly elevated 3/4 angle, like a stage set. A curved reception desk sits at
> the bottom center but leaves open carpet on both sides. Cubicle desks with
> bulky CRT monitors and gray fabric partitions are arranged along the left,
> center and right sides without blocking the central walkway. A glass-walled
> regional manager's office at the back left, a glass conference room at the
> back center, and a break room kitchen at the back right. Warm late-afternoon
> sunlight through venetian blinds, dropped fluorescent ceiling panels, potted
> plants, stacked paper, a copier and a water cooler. Painterly semi-realistic
> brushwork, warm amber and muted teal palette, soft ambient shadows, cozy
> lived-in detail, gentle bloom, cinematic depth. No people, no text, no logos,
> no watermark. The layout should feel airy and navigable, with a spacious
> carpeted center for a multiplayer office social game.

The resulting plate is used at native 1672×941 as the whole world. Walkable
rectangles and interaction points are authored against it in `shared/world.ts`.
It is a fixed camera: everything happens in one readable stage.

### Character turnaround suffix

> Full-body character turnaround sprite sheet for an HD-2D top-down RPG,
> arranged in a clean 2x2 grid. Top-left: front view facing the camera. Top-right:
> back view facing away. Bottom-left: left profile facing left. Bottom-right:
> right profile facing right. The same character in all four cells, identical
> outfit, scale and lighting, centered in each quadrant. Semi-realistic stylized
> painterly game art matching the reference key art, natural proportions with a
> head about one seventh of total height, not cartoon, not chibi, not big eyes,
> not Disney, not anime. Warm light from the upper-left, soft painterly shading,
> clean readable silhouette, full body from head to shoes. Fully transparent
> background, no shadow, no scenery, no text, no watermark, no outline glow, no
> colored rim light.

Character descriptions:

| File | Character |
| --- | --- |
| `michael-sheet.png` | 2005 regional manager, late 40s, gray suit, light blue shirt, maroon patterned tie, short dark hair, glasses, neatly trimmed mustache, holding a white mug |
| `npc-dwight-sheet.png` | Early-30s assistant manager, mustard short-sleeved shirt, brown tie, dark brown slacks, rectangular glasses, side-parted brown hair, stern |
| `npc-pam-sheet-v2.png` | Late-20s receptionist, brown ponytail, floral cream cardigan over a white blouse, long dark skirt, dark flats, gentle smile |
| `npc-jim-sheet.png` | Early-30s tall salesman, light blue dress shirt, navy tie, charcoal slacks, brown shoes, messy brown hair, amused half-smile |
| `player-manager-sheet.png` | Mid-40s Black woman, short natural hair, burgundy blazer, cream blouse, gold necklace, dark trousers, brown heels |
| `player-assistant-sheet.png` | Early-30s South Asian man, thick glasses, mustard knit sweater vest, light blue shirt, patterned tie, beige slacks |
| `player-receptionist-sheet.png` | Mid-20s woman, curly auburn hair, teal cardigan, cream blouse, dark pleated skirt, black flats |
| `player-sales-sheet.png` | Early-30s Latino man, wavy dark hair, blue shirt with rolled sleeves, loosened navy tie, gray slacks |

The model often returns both side views facing the same way. The processor
uses the bottom-right view for `right` and mirrors it for `left`.

### Coffee cart

> Single object game asset isolated on a solid flat bright magenta background:
> a small wooden office coffee cart with a black 2005 drip coffee machine, glass
> carafe, stack of white paper cups, sugar and creamer caddy. Seen from a 3/4
> top-down angle. Painterly HD-2D game art matching the warm 2005 office
> reference, warm light from the upper-left, soft painted shading, no cast
> shadow, no people, no background scenery, no text, no watermark, centered,
> full object visible.

## Processing pipeline

1. **Character sheets** — `scripts/process_character_sheet.py`:
   - detect the 2×2 figures / trim alpha,
   - cut the outermost fringe and soften the rim light,
   - normalize the body to 248 px inside a 260×300 canvas,
   - mirror the right profile for the left view,
   - export front/back/left/right + a 320×320 head-and-shoulders portrait.
   - `scripts/build_character_assets.py` runs all eight and writes to
     `client/public/assets/characters/<key>/`.
2. **Environment plate and key art** — WebP at quality 90–92.
3. **Prop** — magenta key, despill, trim, 320px tall, transparent PNG.
4. **Effects** — a soft contact shadow, a 1672×941 vignette, and a dust mote.
   All generated in `scripts/build_web_assets.py`.

Run:

```bash
python3 scripts/build_character_assets.py
python3 scripts/build_web_assets.py
```

The runtime never loads the source sheets; it loads the processed PNGs and
WebPs from `client/public/assets`.

## Why a fixed camera?

The vertical slice was deliberately built around the painted plate so the
office would feel cohesive on day one. The next iteration can keep the same
asset pipeline and move to a scrolling tile-based floor plan with a following
camera; the world data (`shared/world.ts`) and movement validator are already
separated from the renderer.
