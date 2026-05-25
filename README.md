# Piff

A small, static, phone-first web app for comparing two photos locally in the browser.

- Photos are never uploaded.
- Photos are kept only in memory as object URLs.
- UI preferences only are stored in `localStorage`.
- Built with Vite, TypeScript, and plain DOM/CSS.

## Requirements

- Node.js 22 recommended
- npm

## First-time setup

```bash
npm install
```

## Run locally

```bash
npm run dev
```

Vite will print a local URL, usually:

```text
http://localhost:5173/piff/
```

Because this project is configured with `base: '/piff/'`, use the `/piff/` path when testing locally.

## Run locally and expose to your local network

Useful for testing from a phone or tablet on the same Wi-Fi network:

```bash
npm run dev:host
```

Vite will print a network URL, for example:

```text
http://192.168.1.25:5173/piff/
```

Open that URL on another device connected to the same network.

Notes:

- Keep the dev server running on your computer.
- If the URL does not load, check your firewall/privacy settings and allow incoming connections for Node/Vite.
- On macOS, you may need to approve the incoming network connection prompt.

## Build

```bash
npm run build
```

This runs TypeScript checks and creates a production build in `dist/`.

## Preview production build locally

```bash
npm run preview
```

Then open the URL printed by Vite, usually with the `/piff/` path.

## Useful commands

```bash
# Install dependencies from package-lock.json, useful for CI/fresh clones
npm ci

# Start local dev server
npm run dev

# Start local dev server exposed to your local network
npm run dev:host

# Type-check and build production assets
npm run build

# Serve the production build locally
npm run preview

# Serve the production build exposed to your local network
npm run preview:host
```

## Project structure

```text
.
├── index.html
├── package.json
├── package-lock.json
├── tsconfig.json
├── vite.config.ts
├── src/
│   ├── main.ts      # app state, rendering, file handling, interactions
│   ├── style.css    # layout and UI styling
│   └── icons.ts     # inline SVG icons
└── .github/
    └── workflows/
        └── deploy.yml
```

## Deployment

Deployment is configured through GitHub Actions in `.github/workflows/deploy.yml`.

On pushes to `main`, the workflow:

1. installs dependencies with `npm ci`
2. builds with `npm run build`
3. uploads `dist/` to GitHub Pages
4. deploys using the official GitHub Pages action

Make sure the repository's GitHub Pages settings are configured to use **GitHub Actions** as the source.

## App behavior notes

- Select one `Before` image and one `After` image.
- Comparison controls appear only after both images are loaded.
- Side-by-side mode automatically switches between vertical and horizontal layout based on the comparison container dimensions.
- Slider mode supports horizontal and vertical reveal directions.
- In slider mode, the `After` image sits underneath and sliding reveals the `Before` image on top.
- The Align button opens a temporary onion-skin editor for non-destructive per-photo framing.
- In alignment editing, choose `Before` or `After`, drag the viewport to pan, use the zoom slider, adjust overlay opacity, reset the active photo, then tap Done.
- Alignment is applied to both side-by-side and slider comparison rendering.
- Drag anywhere on the slider comparison area to move the divider.
- Double-tap the slider area to return to 50%.
- Keyboard controls work when the slider area is focused:
  - Arrow keys: small adjustment
  - Shift + Arrow: larger adjustment
  - Home: 0%
  - End: 100%
  - Space / Enter: reset to 50%
- Keyboard controls work when the alignment viewport is focused:
  - Arrow keys: nudge pan
  - Shift + Arrow: larger pan nudge
  - `+` / `=`: zoom in
  - `-`: zoom out
  - `0`: reset active photo alignment

## Persistence/privacy

- Photos are not persisted and are cleared on refresh/reopen.
- Previous object URLs are revoked when replacing photos.
- Current object URLs are revoked on page unload.
- Stored in `localStorage`:
  - comparison mode
  - slider direction
- Not stored:
  - photos
  - slider position
  - alignment/framing adjustments
  - alignment overlay opacity
