# NudgePeek

A lightweight, personal desktop app for intimate photo sharing between small, private groups — a couple, a close family, or a tight-knit friend group. Run as many independent groups as you like from a single app; each one is end-to-end encrypted on its own key.

One person sends a photo; it silently appears on everyone else's desktop in a small floating window.

> Ready to install or run a group? See [`SETUP.md`](SETUP.md).

---

## Screenshots

> The images below are hosted as GitHub attachments (not committed to the repo). To add yours: open a new [issue](https://github.com/Seanji2002/nudgepeek/issues/new) on this repo, drag a PNG into the comment box, copy the generated `![](https://github.com/user-attachments/assets/…)` link, paste it under the matching heading below, uncomment the line, and close the issue without submitting. Use staged data (fake names, a throwaway invite code, a non-personal photo).

### The floating widget

<!-- Capture: bottom-right widget showing a received photo, with the sender pill + group-name label visible. -->
<!-- ![NudgePeek floating widget](PASTE_USER_ATTACHMENTS_URL_HERE) -->

### History feed & comments

<!-- Capture: the main window with one or two photos in the feed and an expanded comment thread under one. -->
<!-- ![NudgePeek history feed with comments](PASTE_USER_ATTACHMENTS_URL_HERE) -->

### Creating or joining a group

<!-- Capture: the "Join the conversation" empty-state with Create / Join cards, or the Create-group modal showing the auto-generated invite code. -->
<!-- ![NudgePeek group picker](PASTE_USER_ATTACHMENTS_URL_HERE) -->

### Group admin

<!-- Capture: the per-group admin panel showing a pending join request and the member list with role labels. -->
<!-- ![NudgePeek group admin panel](PASTE_USER_ATTACHMENTS_URL_HERE) -->

---

## How it works

- **Groups** — create or join multiple groups from one app and switch between them with the header selector. Each group has its own invite code; the owner shares it out-of-band, and the owner or an admin approves people who request to join.
- **Floating widget** — a small frameless window that stays on top of other windows, always visible. Draggable, hideable, auto-positions itself to the bottom-right of the screen. New photos from any group you're in surface here, labeled with the group name.
- **System tray / menubar** — the app lives in the tray and never appears in the taskbar. Closing the widget doesn't quit the app.
- **Instant delivery** — backed by Supabase Realtime; photos arrive in under two seconds.
- **End-to-end encrypted photos** — every photo is encrypted on your machine before upload (see [Encryption](#encryption) below). The server only ever sees random bytes.
- **Photo history** — open the history window from the tray to see the active group's past photos in reverse-chronological order, with inline comments under each photo.
- **Auto-launch** — starts silently on login so the widget is always there.
- **In-app updates** — when a new version ships, NudgePeek downloads it inside the app and walks you through installing, without sending you off to a download page.

---

## Encryption

Photos are encrypted client-side before they ever leave your machine. A breach of the Supabase database and storage bucket yields random bytes, not images.

- **One group key per group** (XChaCha20-Poly1305 from libsodium). Every photo in a group is encrypted with that group's key and a fresh nonce on your device, then uploaded as opaque bytes; the server never sees a JPEG. Keys are independent per group, so leaking one group's data exposes nothing about any other.
- **Each member has their own X25519 keypair.** The private key is encrypted with a key derived from your password (Argon2id) before it's stored, so only you can decrypt it.
- **Joining a group is a sealed handoff.** When an owner or admin approves your join request, their client seals that group's key to your public key and writes a row to `vault_grants`. From that point you can decrypt every photo in the group, including ones sent before you joined.
- **Local key cache.** After the first successful sign-in, each group key you can access is cached in your OS keychain (macOS Keychain / Windows DPAPI / Linux libsecret), so subsequent app launches don't need your password. Signing out clears them all.
- **Comments and metadata are not encrypted.** Sender, timestamp, hidden-flag, and comment text are visible in the database — only photo content is encrypted.
- **Forgotten password = lost access.** Nobody — not an owner/admin, not Supabase — can recover your private key. An owner/admin deletes the account, you sign up again, and they re-approve you for each group. Past photos stay readable for every other member.

What an attacker who exfiltrated the entire Supabase project would have to do to read a single photo: brute-force one member's password through Argon2id (interactive cost), use the derived key to unwrap that member's private key, then unseal the relevant group key from their `vault_grants` row. There is no shortcut on the server side.

---

## Contributing

Building from source, filing bugs, or sending pull requests? See [`CONTRIBUTING.md`](CONTRIBUTING.md).
