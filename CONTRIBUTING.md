# Contributing

Notes for developers working on NudgePeek.

---

## Prerequisites

- [Node.js](https://nodejs.org) v20+ (the pinned version is in `.nvmrc`)
- A [Supabase](https://supabase.com) project for testing (free tier is sufficient). Provision its backend with `npm run db:setup` — see [`SUPABASE_SETUP.md`](SUPABASE_SETUP.md).

---

## Dev setup

```bash
# 1. Clone and install
git clone https://github.com/Seanji2002/nudgepeek
cd nudgepeek
npm install

# 2. Provision your Supabase backend (one-time).
#    Copy .env.example to .env and fill in SUPABASE_DB_URL (session connection,
#    port 5432) + optionally SUPABASE_ACCESS_TOKEN, then:
npm run db:setup

# 3. Start the dev server
npm run dev
```

Backend commands (all read connection info from `.env`; full details in [`SUPABASE_SETUP.md`](SUPABASE_SETUP.md)):

- `npm run db:setup` — apply the schema (idempotent; safe to re-run). Auto-applies the two required Auth settings if `SUPABASE_ACCESS_TOKEN` is set, otherwise prints a reminder.
- `npm run db:reset` — wipe everything (DB + photo files), then rebuild a fresh backend.
- `npm run db:nuke` — wipe everything and stop, no rebuild.

`db:reset` and `db:nuke` delete the photo files from storage too, so they require `SUPABASE_SERVICE_ROLE_KEY` in `.env` and fail fast without it. Prefer setting up the backend by hand (dashboard + SQL)? Option B in [`SUPABASE_SETUP.md`](SUPABASE_SETUP.md) covers it.

On first launch the app shows a **Connect your Supabase project** screen — paste your project URL and anon key from **Supabase → Settings → API**. They're saved encrypted in the OS keychain (`safeStorage`) so you only enter them once per machine.

If you'd rather skip that screen during development, copy `.env.example` to `.env` and fill in `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY`. Env vars are used as a fallback when nothing is stored. Stored config (entered via the in-app form) always wins over `.env`.

> **Windows note:** If you see `Error: Electron failed to install correctly` on first run, the
> Electron binary didn't download during `npm install` (a known intermittent issue). Fix it by
> deleting `node_modules/electron` and re-running `npm install`, or by running
> `node node_modules/electron/install.js` directly.

The app opens with:

- A system tray icon
- The history window (shown automatically on launch; re-open via right-click tray → **Open History**)
- The floating widget (hidden until you log in and receive a photo)

---

## Code checks

```bash
npm run typecheck      # tsc --noEmit
npm run lint           # eslint .
npm run format         # prettier --write .
npm run format:check   # prettier --check .
```

CI runs typecheck + lint + format:check on every push. Run them locally before pushing.

---

## Building distributable installers

```bash
# Build for the current OS
npm run dist

# Build specifically for Windows (NSIS installer)
npm run dist:win

# Build specifically for macOS (DMG)
npm run dist:mac
```

Output (the installer) is placed in `release/` (configured in `electron-builder.yml`).

---

## Cutting a release (maintainer only)

```bash
# from a clean working tree on main
npm version patch              # bumps package.json + creates a v-prefixed tag
git push && git push --tags
```

GitHub Actions runs the [release workflow](.github/workflows/release.yml) across macOS, Windows, and Linux runners and creates a **draft** GitHub release with installers for all three platforms attached (macOS ships a separate `arm64` and `x64` DMG). Review the draft, smoke-test an artifact, then click **Publish release** to make it visible — at which point installed clients will start auto-updating.

> **macOS auto-update caveat:** macOS builds are ad-hoc signed (`identity: '-'`, no Apple Developer ID), so Squirrel.Mac can't swap the running bundle — it verifies a code-signature requirement that an ad-hoc signature (no team identifier) can't satisfy. Instead of the native `quitAndInstall`, macOS uses an **assisted DMG install** (`src/main/macUpdater.ts`): the in-app updater resolves the arch-correct `.dmg` from the published release, downloads it itself (once, with progress), then opens it so the user drags NudgePeek into Applications and reopens. Windows and Linux auto-update in place via electron-updater. Configuring a Developer ID (signing + notarization) would let macOS auto-update in place too and let the existing `quitAndInstall` path run.
>
> Because the assisted path fetches the DMG by name from the release, keep the published mac DMG asset names consistent — `resolveDmgUrl` matches `*arm64*.dmg` for Apple Silicon and the non-arm64 `.dmg` for Intel.

> **CI secrets are optional.** The app prompts users to paste their own Supabase URL + anon key on first launch, so a released build doesn't need any creds baked in. If you _do_ want a default to ship in the bundle (so users without a setup never see the form), set these as repository secrets in GitHub (Settings → Secrets and variables → Actions):
>
> - `VITE_SUPABASE_URL`
> - `VITE_SUPABASE_ANON_KEY`
>
> When set, they're used as a fallback. The user can still override by clicking **Use a different project** on the login screen.

---

## Tech stack

| Layer   | Choice                                       |
| ------- | -------------------------------------------- |
| Desktop | Electron 42                                  |
| UI      | React 19 + TypeScript + CSS Modules          |
| Build   | electron-vite + electron-builder             |
| Backend | Supabase (Auth, Storage, Realtime, Postgres) |
| State   | Zustand                                      |
