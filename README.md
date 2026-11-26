# 3D Portfolio

A multiplayer world of drifting dust where you skate a starry plaza as the Bitboard rider: the 3-D companion to [brodymcfarland.com](https://brodymcfarland.com/). It takes the 2-D site's background (graphite clouds and silver particles) and builds it out into three dimensions. The riding is Bitboard itself (its physics, controls, rider and camera), and every project has its own pad round the square, full of ledges, rails and stairs, painted in that project's website colours. Anyone else on the site rides alongside you.

Next.js 16 · React 19 · React Three Fiber 9 · drei 10 · postprocessing · custom GLSL · Tailwind 4 · Cloudflare Durable Objects (multiplayer)

## Run

```bash
npm install
npm run dev        # http://localhost:4000
npm run build
npm run rt:deploy  # redeploy the multiplayer relay (only when realtime/ or lib/netShared.ts changes)
```

## Layout

- `lib/portfolio.ts`: **all content** (projects, stats, skills, socials, contact). It mirrors the 2-D site, so keep the two in step.
- `bitboard/`: Bitboard's engine, copied unchanged from `~/Projects/Skate` (see its README): skater physics, input (keyboard, controller, phone thumbs), the rider model and poses, bails, no clip flying, the chase camera, the world builder and the street spots.
- `lib/layout.ts`: where everything is. Bitboard runs in metres; the scene shows it scaled up 2.2× and turned (+X runs down -Z). The square, the eight places round it (a corner or the middle of a side each), where you start, the quarter pipes, each project's archway (`ARCH`, `archAt`: built into the quarter behind its pad) and each project's website theme.
- `lib/sidewalk.ts`: the world you skate, built with Bitboard's builder. A square plaza with a pyramid (the hub) in the middle and a pad round the outside for each project, the skills, contact and the way out. The spots (`lib/parkSpots.ts`: ledges, double ledges, manual pads, flat bars, rainbow and snake rails, table tops, launch gaps, bank spines, stair sets, hubbas and wallrides, all a tier taller than Bitboard's for the lighter gravity) are laid out in lines that flow: a spoke out from the hub toward every place, one line across every pad into the quarters (a project's runs straight at the gap under its archway), and a lane between each pair of places. Each line takes the least-used spot so far that fits, so the square gets a bit of everything. **The layout changes every day** (the seed is the UTC date, so everyone riding today gets the same square); `?seed=anything` picks another. Quarter pipes run all round the edge, curving round the corners like a bowl's (the corners are Bitboard terrain, the quarter's curve swept round). The whole ring of quarters, corners and decks is drawn as one smooth mesh of our own (`quarterRing`), finely stepped and lit by its true curve, over undrawn solids that do the physics, with a real coping (a `'coping'` grind edge, which is what Bitboard's skater stalls and grinds off a wall onto) and a deck behind. Behind each project's pad the quarter is cut away and a concrete arch rises out of the coping over the gap: the coping is one grind line that runs up over the arch and back down, so you can grind up and around it (the coping is one closed loop round the whole square, over the arches and round the corners), and you can ride on top of it or roll under it into a little alcove with a small quarter at the back to ride out on. The arch's underside floats (Bitboard solids with a raised `base`), so the arch is also drawn as a closed mesh of our own. An invisible wall too tall to air over stands behind the decks; past it is the void, a 'fall' surface, as a backstop. Gravity is turned down here (8.9 m/s², from Bitboard's 12.5) through Bitboard's own `TUNING`. `BORDER` is the square's edge.
- `lib/world.ts`: the landmarks along the line, the per-frame `pilot` (where you are, for everything that reacts to you) and `controls`, and the small UI store (open panel, what you're near, flying). There's no title card: you load straight onto the board, gathering up out of the dust.
- `lib/astral.ts`: the astral dust. `AstralRig` draws Bitboard's posed rider as one cloud of points posed on the GPU: each frame only the meshes' matrices go up (a small texture), and only cloth is re-laid on the CPU. It gathers the rider up out of a swirl of dust as you arrive. `bakePoints` scatters static surfaces, and `ripple` is the ring of light that runs out through the dust when you roll onto a place.
- `lib/skateFx.ts` + `lib/sparks.ts`: what skating does to the dust, watched from outside like Bitboard's sound: rings kicked up by pops and landings, shockwaves through the dust (lib/wake.ts), and the wheels' trail. Sparks is one GPU ring buffer of short-lived particles.
- `lib/perf.ts`: the share of particles the frame can afford, from the frame-rate monitor; the square's dust, the dust round you and the nebula thin out with it. Far chunks of the square also draw fewer dots.
- `bitboard/sound.ts`, `bitboard/replay.ts`, `bitboard/capture.ts`: Bitboard's skate sounds (its recordings are in `public/sounds/skate/`, loaded by our own `bitboard/soundFiles.ts` since Next has no import.meta.glob), and its instant replay with PHOTO and SAVE CLIP.
- `components/world/`: everything inside the canvas.
  - `Ride`: you. It runs Bitboard's input, skater (fixed 120 Hz steps), model, bails, no clip and chase camera exactly as the game does, then carries the result into the scene and draws the rider as dust. It also handles click-and-drag looking round (`lib/look.ts`: on the board the camera swings round you and eases back; flying, a sideways drag turns you; the view glides after the drag and swings round a smoothed point on the rider, so it doesn't shake), what you're near, jumps between places (a panel's previous / next), and the multiplayer send.
  - `Sidewalk`: the world as dust over solid, softly lit surfaces in the square's greys (dark ground, light grey features). The features materialise as you come near (`FORM_GLSL` in `lib/astral.ts`): far off each is a faint scatter of its own dust, which gathers into shape as you approach (fully formed within about 16 m), and the solid surface dissolves in behind it with a glowing blue edge. The ground, the quarters and the arches are always there. Thicker, brighter dots trace every corner of every feature, every edge you can grind and the edge of the ground, so you can read what you're riding at. It's chunked so off-screen parts aren't drawn.
  - `Sky`: the site's fbm graphite clouds over view direction, baked once into a cubemap along with a galaxy band and the far-off nebulae, plus a separate field of star points (crowding into the band) and the odd shooting star.
  - `Nebula`: soft clouds of coloured haze with fine motes through them, all round the square (above, out past its edges and far below). They lean toward a project's colours near its pad and thin out as you fly into them.
  - `Motes`: dense dust hanging low over the ground round you, carried along with you and parted by the wake as you skate through it (the wake runs at body height on the board).
  - `Dust`: an infinite particle field wrapped around the camera. It reads the shared wake in `lib/wake.ts`, so you carve a swirling tunnel through it as you go.
  - `Formation`: turns an image or a line of text into a particle cloud that gathers on load and scatters when you go through it. The hero portrait, the name and the project cards all use it.
  - `Hero`: the portrait and the name, hung on the sky's dome (`lib/dome.ts`: a sphere round the camera, like the stars) straight ahead as you arrive: the portrait big and low in the sky, the name just over the horizon under it.
  - `Station`: a project card hung just behind and above its archway, built from dust like the portrait (`sampleCard` in `lib/sample.ts`): the screenshot as dots in its own colours, the dates, name and stack as dust lettering, and the card's edge as a dotted hairline. It faces out over the square, leans a little toward you and brightens as you come near.
  - `Flames`: nebula flames welling up behind the quarter pipes all the way round, in the colours of the place each stretch is behind.
  - `Skills`: every tool as a little cluster of stars on the sky's dome, in three rings above the horizon and clear of the portrait: its logo in fine dots in its own colours (dark logos in starlight), with its name in crisp white dots underneath. Each one always turns to face you. All of them are one draw call.
  - `Portal` (contact and the exit to the 2-D site): a spinning ring of dust round its words, in dust too.
  - `Rider` and `Peers`: everyone else, as a lighter dust rider in Bitboard's poses, on a board when they're skating (the `F_SKATE` flag).
- `components/ui/`: the DOM overlay (HUD, the controls card, panels, chat), styled with the site's tokens in `styles/globals.css`. Bitboard's phone controls are styled in `styles/bitboard.css`.
- `lib/net.ts` + `lib/netShared.ts` + `realtime/`: the multiplayer relay (unchanged protocol; the beanie colour rides the skin's `topColor`).
- `lib/me.ts`: your call sign and colour, kept in localStorage. No accounts, and no server storage.
- `lib/audio.ts`: fully synthesised sound (drone, speed-driven wind, UI blips). No audio files.

## Controls

Bitboard's own, with its key bindings, controller layout and phone thumbs:

- **Keyboard:** **W** push · **S** brake · **A / D** turn · **Space** crouch, let go to ollie · **Q / E** kickflip and heelflip · **J K L I** grabs · **Shift** press (blunts) · **R** rewind · **H** instant replay · **F** off the board to fly (WASD, Space / Shift up and down), **F** again to drop back on.
- **Controller:** as in Bitboard, Skater XL style: A push · B brake · LT / RT turn · right stick (the back foot) down and flick up to ollie · left stick (the front foot) flicks for kickflips and heelflips · LB / RB grab · Y rewind · Start replay · D-pad down to fly (left stick moves, right stick turns and rises, LB boosts, A drops back on).
- **Phone:** Bitboard's thumb sticks and buttons.
- **Mouse:** click and drag to look around.

The controls card (`components/ui/Controls.tsx`) sits bottom left (top left on phones): just the keys, in the buttons of whatever you last used (`lib/device.ts`), switching to the flying ones while you fly. Collapse it to a pill (remembered); **?** opens and closes it. The frame rate shows top left.

At a landmark, **V** (or the controller's View button) opens it. **Enter** chats and **Esc** closes.

## Quality

`lib/quality.ts` picks a tier from the device: touch, a small screen, a weak CPU or low memory selects `low`. Low uses fewer dust points, coarser particle sampling, no bloom and shorter trails. Force a tier with `?quality=low|high`. The tiers also cap resolution (1.5× DPR on both), and if the frame rate keeps sagging at the lowest resolution, the bloom pass is dropped too.

Things that keep it fast everywhere: the fbm sky is rendered once into a cubemap on the first frame (after that it is one texture lookup per pixel); every voxel is drawn in two instanced calls with a Lambert material; each rider bakes its rigid parts into about 15 vertex-coloured meshes; dust, formations and trails are GPU-animated points whose buffers never re-upload.

## Assets

- `public/world/hero.png`: the portrait that becomes the particle hero.
- `public/world/projects/*.jpg`: project screenshots, the same images as the 2-D site.
- `public/textures/skills/*.png`: logo discs generated from `simple-icons` by `npm run assets` (`scripts/generate-assets.mjs`; the room-texture parts of that script are left over from the old bedroom and no longer used).

## Credits

- Tech logos from [simple-icons](https://simpleicons.org/).
