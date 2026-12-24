# OUMUA brand library

The mascot **Oumua** is a small interstellar rock with glowing eyes and a purple flame tail. It's named after ʻOumuamua, the first interstellar object seen passing through our solar system. Oumua *is* the logo. The name OUMUA is a separate wordmark and never goes inside the mascot.

All assets are vector SVGs generated from one definition, `scripts/build-brand.mjs`, which is a hand-built recreation of the original concept art. To change the mascot, edit that script and run:

```sh
node scripts/build-brand.mjs        # SVGs → assets/brand/ and web/design-system/brand/
node scripts/export-brand-png.mjs   # PNG, ICO and desktop app icons (needs Playwright's Chromium)
```

The original concept image isn't stretched, traced or rasterized into these files.

## Files

| File | Use |
|---|---|
| `mascot.svg` | Full mascot, transparent background (hero art, docs, slides) |
| `mascot-on-dark.svg` / `mascot-light.svg` | Full mascot on the dark or light brand background |
| `mascot-mono-dark.svg` / `mascot-mono-light.svg` | One-colour versions (print, embossing, stamps) |
| `mascot-no-tail.svg` | Compact mascot for tight spaces |
| `icon.svg`, `icon-dark.svg`, `icon-light.svg` | App icon (simplified mascot) on a rounded square |
| `icon-mono-dark.svg`, `icon-mono-light.svg` | Monochrome app icon, transparent background |
| `icon-maskable.svg` | PWA/Android maskable icon (mascot inside the safe zone) |
| `favicon.svg`, `favicon.ico` | Browser tab icon, built to be legible at 16×16 |
| `wordmark.svg`, `wordmark-dark.svg`, `wordmark-primary.svg` | The OUMUA wordmark (geometric letter paths; no font needed) |
| `lockup-horizontal.svg` | Mascot + wordmark side by side |
| `social-avatar.svg`, `social-banner.svg`, `og-image.svg` | Profile picture (400²), header banner (1500×500), link preview (1200×630) |
| `illustration-hero.svg` | Homepage hero |
| `illustration-loading.svg` | Animated loading state (honours `prefers-reduced-motion`) |
| `illustration-empty.svg` | Empty states (sleepy Oumua) |
| `illustration-error.svg` | Errors (surprised Oumua) |
| `illustration-success.svg` | Success / completion |
| `illustration-focus.svg` | "Working on it" (focused Oumua) |
| `png/` | Raster exports: icons 16–1024, favicons, apple-touch-icon, maskable icons, social images |

## Palette

| Token | Hex | Use |
|---|---|---|
| Background | `#08070D` | Page background |
| Secondary background | `#100D19` | Panels, icon tile |
| Surface | `#171224` | Cards |
| Primary | `#7950D8` | Buttons, outer flame |
| Accent | `#A77BFF` | Links, highlights, mid flame |
| Lavender | `#D4C0FF` | Rim light, inner flame |
| Text | `#F7F4FC` | Body text, eyes |
| Muted | `#A39BAF` | Secondary text |

## Usage rules

- Keep the mascot's proportions: scale it uniformly and never stretch it.
- Keep clear space around the mascot of at least the height of one eye.
- The mascot flies up and to the right (forward). Don't mirror it.
- Never put the word OUMUA, or any other text, on the mascot's body.
- On light backgrounds, use `mascot-light.svg`, `icon-light.svg` or a monochrome version.
- Expressions (`happy`, `sleepy`, `surprised`, `focused`) are for UI states only. The default expression is happy.
- The concept is inspired by ʻOumuamua. Use the ʻokina (ʻ) when writing the object's name, and don't suggest the brand is endorsed by any observatory or agency.
