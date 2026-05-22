# NudgePeek Encryption

NudgePeek is end-to-end encrypted: photos are encrypted on the sender's device
and only decryptable by group members. The server stores ciphertext, sealed
keys, and metadata — never plaintext photos, group keys, or unwrapped private
keys.

All primitives come from **libsodium**. We assemble standard constructions; we
don't roll our own.

## Key hierarchy

Three keys, each with a distinct job:

| Key | Construction | Scope | Purpose |
|-----|-------------|-------|---------|
| **Identity keypair** | X25519 (`crypto_box`) | per user | receives sealed group keys |
| **Group key** | 32-byte symmetric (`crypto_secretbox`) | per group | encrypts photos |
| **KEK** | Argon2id(password, salt) → 32 bytes | derived, in-memory | wraps the private key for storage |

The pattern is the usual hybrid one: a fast symmetric key (the group key)
encrypts the bulk data (photos), and asymmetric sealing distributes that group
key to each member. The KEK exists only so the private key can be stored
server-side without exposing it.

## Account provisioning

Runs on signin/signup while the password is in memory:

```
salt        = randombytes(16)
KEK         = Argon2id(password, salt)         # crypto_pwhash, INTERACTIVE limits, Argon2id13
keypair     = crypto_box_keypair()             # X25519
wrapped_sk  = crypto_secretbox(sk, nonce, KEK)

upload → { public_key, encrypted_private_key, private_key_nonce, kdf_salt }
```

Never uploaded: the password, the KEK, or the unwrapped private key. On a new
device, the client fetches `kdf_salt` + `encrypted_private_key`, re-derives the
KEK from the typed password, and unwraps the private key locally. No password
recovery path exists — losing it means losing the wrapped key.

## Group creation

A group has exactly one symmetric group key:

```
group_key   = randombytes(32)
sealed_self = crypto_box_seal(group_key, own_pk)   # sealed to your own public key
upload      = { name, invite_code, sealed_self }   # your grant
```

The group key is random — not derived from any password. Even your own copy is
stored sealed to your public key. Grants live in the `vault_grants` table
(`group_id`, `sealed_group_key`).

## Join + approval

Two steps. Joining creates an unapproved membership; an existing member approves
by issuing a sealed grant:

```
# approver side
new_pk      = lookup new member's public key
sealed      = crypto_box_seal(group_key, new_pk)
upload      = { group_id, user_id, sealed_group_key: sealed }

# new member side
group_key   = crypto_box_seal_open(sealed, own_pk, own_sk)
```

`crypto_box_seal` uses an ephemeral keypair, so the approver needs only the new
member's public key, and the new member opens with their own private key. The
group key transits a server that can't read it; neither side exposes a private
key.

## Send

```
nonce  = randombytes(24)
ct     = crypto_secretbox_easy(plain, nonce, group_key)   # XSalsa20-Poly1305
blob   = nonce || ct
upload blob → storage as <group_id>/<sender_id>/<uuid>.bin
insert photos row → { sender_id, group_id, storage_path, hidden }
```

Fresh per-photo nonce (random 24-byte XSalsa20 nonces are safe to generate
randomly). `secretbox` is authenticated (Poly1305), so tampering fails
decryption rather than yielding controlled plaintext. The stored blob is
indistinguishable from random.

## Receive

```
url       = createSignedUrl(storage_path, 3600s)
blob      = fetch(url)
nonce, ct = split(blob, 24)
plain     = crypto_secretbox_open_easy(ct, nonce, group_key)   # throws on bad MAC
```

No key exchange at view time — the group key is already held. The signed URL is
time-limited and only points at ciphertext anyway.

## Local key cache

Unsealed group keys are cached per-group on disk via the operating system's
secure storage (the OS keychain), so they aren't re-unsealed every launch. If
secure storage is unavailable, they fall back to base64. Signing out clears them
all.

## Server visibility

Stored: public keys, password-wrapped private keys, sealed group keys,
ciphertext blobs, and **plaintext metadata** (group membership, timestamps,
comment bodies). The server cannot derive any group key or plaintext photo from
what it holds — so a breach or storage-provider subpoena yields only sealed
boxes and noise. Image contents are protected; the fact and timing of posts are
not.

## Primitives

`crypto_pwhash` (Argon2id13), `crypto_box_keypair` (X25519),
`crypto_secretbox_easy`/`_open_easy` (XSalsa20-Poly1305),
`crypto_box_seal`/`_seal_open`, `randombytes_buf`.
