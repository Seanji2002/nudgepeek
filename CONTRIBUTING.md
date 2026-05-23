# Contributing

Notes for developers working on NudgePeek.

---

## Prerequisites

- [Node.js](https://nodejs.org) v18+
- A [Supabase](https://supabase.com) project for testing (free tier is sufficient)

---

## Dev setup

```bash
# 1. Clone and install
git clone https://github.com/Seanji2002/nudgepeek
cd nudgepeek
npm install

# 2. Generate placeholder icons (already done if you cloned a full copy)
npm run icons

# 3. Provision your Supabase backend (one-time).
#    Copy .env.example to .env and fill in SUPABASE_DB_URL (session connection,
#    port 5432) + optionally SUPABASE_ACCESS_TOKEN, then:
npm run db:setup
#    Re-runnable; `npm run db:reset` wipes and rebuilds. See SUPABASE_SETUP.md.

# 4. Start the dev server
npm run dev
```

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

> **Note on icons:** There's a single source asset — `resources/icon.png`, a **square** PNG (1024×1024 ideal). electron-builder derives the macOS `.icns`, the Windows `.ico`, and the menu-bar tray icon from it at build time, so no separate `.ico` or `trayTemplate` files are needed.
>
> electron-builder requires that source to be square and ≥512×512. If your artwork isn't, normalize it first:
>
> ```bash
> npm run icon:prepare -- path/to/your-icon.png   # or drop it at resources/icon-source.png and run with no args
> ```
>
> This scales the whole image onto a transparent 1024×1024 square (nothing cropped or distorted) and writes `resources/icon.png`. Add `-- --cover` to crop-to-fill instead of pad. Replace the placeholder with production-quality artwork before distributing.

---

## Cutting a release (maintainer only)

```bash
# from a clean working tree on main
npm version patch              # bumps package.json + creates a v-prefixed tag
git push && git push --tags
```

GitHub Actions runs the [release workflow](.github/workflows/release.yml) across macOS, Windows, and Linux runners and creates a **draft** GitHub release with all three installers attached. Review the draft, smoke-test an artifact, then click **Publish release** to make it visible — at which point installed clients will start auto-updating.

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
