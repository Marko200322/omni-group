# Omni Group Tech — machinery video (real UI)

**File:** `Omni-Group-Tech-machinery.mp4` (~45s, 1920×1080)  
**Source:** live screenshots from `https://omnigrouptech.com` (not mock slides).

| Frame | File | Page |
|-------|------|------|
| Home | `real-01-home.png` | `/` |
| Pricing | `real-02-pricing.png` | `/pricing` |
| Solutions | `real-03-solutions.png` | `/solutions` |
| Products | `real-04-products.png` | `/products` |
| Live site | `real-05-live-site.png` | `/sites/…` |
| Ask Omi | `real-06-omi.png` | `/` with Omi open |

**Rebuild:** from this folder (needs Playwright + ffmpeg):

```bash
node capture-real.mjs
node build-real-video.mjs
```

**VO / captions:** `VOICEOVER-SCRIPT.md` · `Omni-Group-Tech-machinery.en.srt`  
**Marko gap tests:** `node scripts/probe-marko-email-gaps.mjs` → `docs/evidence/_marko-email-gaps-*.md`
