# Omni Group Tech — Beta Homepage

Isolated design preview matching the owner reference mockup. **Not** part of `omnigroup-web`, CI, or production deploy paths.

## Run locally

```bash
cd apps/omnigroup-web-beta
npm install
npm run dev
```

Open [http://localhost:3020](http://localhost:3020).

## Build

```bash
npm run build && npm start
```

## Hero visual

- Photorealistic Earth uses textures in `public/textures/` (see `TEXTURES-LICENSE.md`).
- WebGL loads after user interaction or idle timeout; `public/hero-fallback.webp` is the static LCP layer.
- `prefers-reduced-motion` keeps the static image only.

## Honesty notes

- Catalog stats (`50` industries, `1,150` sellable SKUs, `23` base products) mirror repo/API evidence; see `lib/catalog-stats.ts`.
- The “Trusted by Global Leaders” logo row is explicitly labeled **placeholder** — no client relationships with those brands.
- The mockup’s **99.9% Uptime** stat is **not** shown (not a measured claim); replaced with **23 Base Solutions**.