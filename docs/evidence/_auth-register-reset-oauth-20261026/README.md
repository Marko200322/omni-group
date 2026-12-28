# Auth: register + reset + 2FA + OAuth (soft 2026-10-26)

## Verdict

| Flow | Soft HTTPS | Notes |
|------|------------|--------|
| Register → session | **PASS** | `/api/auth/register` 200 + login cookie |
| Forgot → reset → login | **PASS** | `_devToken` when `AUTH_EXPOSE_RESET_TOKEN=true` (soft); email path also wired via Resend |
| 2FA status + setup | **PASS** | Dashboard `TwoFactorSettings`; setup returns secret + otpauthUrl |
| Google / GitHub buttons | **HONEST GATE** | `/api/auth/oauth/providers` → `[]` until Marko sets `GOOGLE_OAUTH_*` / `GITHUB_OAUTH_*`; start redirects `login?oauth=not_configured` |

## Evidence

- `SUMMARY.json` — register / forgot / reset / login / oauth gate
- `SUMMARY-2FA.json` — 2FA status + setup
- `probe.mjs`, `probe-2fa.mjs`

## Marko (OAuth live)

Set on soft web env (then recreate web):

```
GOOGLE_OAUTH_CLIENT_ID=...
GOOGLE_OAUTH_CLIENT_SECRET=...
GITHUB_OAUTH_CLIENT_ID=...
GITHUB_OAUTH_CLIENT_SECRET=...
```

Callback URLs:

- `https://omnigrouptech.com/api/auth/oauth/google/callback`
- `https://omnigrouptech.com/api/auth/oauth/github/callback`

`OAUTH_BRIDGE_SECRET` already synced to Atina `JWT_SECRET` on soft.
