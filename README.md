# NudgePeek

A lightweight, personal desktop app for intimate photo sharing between small, private groups — a couple, a close family, or a tight-knit friend group. Run as many independent groups as you like from a single app; each one is end-to-end encrypted on its own key.

One person sends a photo; it silently appears on everyone else's desktop in a small floating window.

> Ready to install or run a group? See [`SETUP.md`](SETUP.md).
> Hosting your own backend? Provision Supabase in one command (`npm run db:setup`) — see [`SUPABASE_SETUP.md`](SUPABASE_SETUP.md).

---

## Screenshots

### The floating widget

<img width="1440" height="900" alt="NudgePeek floating widget" src="https://github.com/user-attachments/assets/1693a97d-f248-48bb-bec7-712ec8de8f08" />

### History feed & comments

<img width="703" height="746" alt="NudgePeek history feed with comments" src="https://github.com/user-attachments/assets/074de1ec-d052-45f2-9b1c-d97766ae374e" />

### Creating or joining a group

<img width="702" height="754" alt="NudgePeek group picker" src="https://github.com/user-attachments/assets/b8a63d30-0c5e-4746-9955-f14d46ec6914" />

### Group admin

<img width="698" height="743" alt="NudgePeek group admin panel" src="https://github.com/user-attachments/assets/19c64e98-765b-4ef2-9192-78e0307a4981" />

---

## How it works

- **Groups** — create or join multiple groups from one app and switch between them with the header selector. Each group has its own invite code; the owner shares it out-of-band, and the owner or an admin approves people who request to join.
- **Floating widget** — a small frameless window that stays on top of other windows, always visible. Draggable, resizable, and hideable; auto-positions to the bottom-right on first run. New photos from any group you're in surface here, labeled with the group name — click one to mark it read and reveal the next, or pin the widget to keep the last photo on screen.
- **System tray / menubar** — the app lives in the tray and never appears in the taskbar. Closing the widget doesn't quit the app.
- **Instant delivery** — backed by Supabase Realtime; photos arrive in under two seconds.
- **End-to-end encrypted photos** — every photo is encrypted on your machine before upload (see [`ENCRYPTION.md`](ENCRYPTION.md)). The server only ever sees random bytes.
- **Photo history** — open the history window from the tray to see the active group's past photos in reverse-chronological order, with inline comments under each photo.
- **Auto-launch** — starts silently on login so the widget is always there.
- **In-app updates** — when a new version ships, NudgePeek downloads it inside the app and walks you through installing, without sending you off to a download page.

---

## Contributing

Building from source, filing bugs, or sending pull requests? See [`CONTRIBUTING.md`](CONTRIBUTING.md).
