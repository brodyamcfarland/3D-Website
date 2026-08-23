# 3D Portfolio

Interactive 3D version of [brodymcfarland's portfolio](https://website-v3-orcin.vercel.app/). Shoot the ball at objects to navigate.

Next.js 16 · React 19 · React Three Fiber 9 · drei 10 · cannon physics · Tailwind 4

## Run

```bash
npm install
npm run dev      # http://localhost:3000
npm run build    # production build
npm run assets   # regenerate textures (see below)
```

## Layout

- `lib/portfolio.ts` — **all content** (projects, skills, contact links, nav). Edit this to keep the 3D site in sync with the 2-D site. Every cannon body name the ball can hit maps to a URL in `targets`.
- `lib/quality.ts` — device tier detection (touch / small screen / low CPU or memory → `low`). Controls DPR, texture size, star count, point-grid density, sphere segments, reflections and post-processing.
- `components/Scene.tsx` — shared canvas: lights, physics world, room, ball, orbit controls, effects.
- `components/Page.tsx` + `Hud.tsx` — page shell with name/nav/help overlay and loading bar.
- `pages/*` — each page only lists the props it places in the room.

## Assets

Source images live in `assets-src/` (4K PBR set, screenshots, hero, LinkedIn logo); the folder is git-ignored and **not served**. Generated outputs in `public/textures/` are committed, so a fresh clone works without it. `npm run assets` (`scripts/generate-assets.mjs`) writes optimised files into `public/textures/`:

- `ball/*_1k.jpg` (phones) and `*_2k.jpg` (desktop) instead of four 4K JPGs (~36 MB → ~0.8 MB)
- `skills/*.png` and `contact/*.png` logo spheres generated from `simple-icons`
- `projects/*.jpg` 512×768 cards — resized screenshots, or generated title cards for projects without one

To add a project screenshot, drop it in `assets-src/project_screenshots/`, add it to the `screenshots` map in the script, and add the project in `lib/portfolio.ts`.

## Mobile

Low tier: 1K textures, no reflections / post-processing, 24-segment spheres, 300 stars, 40×40 point grid, DPR capped at 1.5, physics solver at 5 iterations. Portrait widens the camera FOV. Touch help text replaces mouse help.

## Credits

- "cat loaf" 3D model by Hiroyuki Kajiwara (hk), via [poly.pizza](https://poly.pizza/m/5qGO_C5GvAB) — CC-BY 3.0.
- Tech logos from [simple-icons](https://simpleicons.org/).
