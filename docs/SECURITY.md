# Security Design and Transfer Protocol Specification (安全设计与传输协议规范)

<p align="right">
  <strong>English</strong> · <a href="SECURITY.zh-CN.md">简体中文</a>
</p>

This document explains what QR Transfer protects, how it protects it, what it can and cannot defend against, and gives the complete specification of version 1 of the transfer protocol, for audits and independent implementations. Usage and deployment are covered in the [README](../README.md).

## 1. Security goals

Transfer text or files between the source machine and the target machine such that:

| Goal | Meaning |
| --- | --- |
| Confidentiality | Without the passphrase, someone holding every QR code still cannot read the content, the file name, or the content length |
| Integrity | If any frame is altered, truncated, or replaced, the transfer never completes |
| No traces | The page stores nothing in the browser or on the server; a refresh destroys everything |
| No network | Data travels only over the "screen → camera" optical channel |
| Human confirmation | The receiver can confirm that "what was received is what the sender showed it was sending" |

What it does **not** protect against is covered in [section 8](#8-known-limitations-and-residual-risk).

## 2. Trust model

```
┌──────────────┐  encrypted QR codes on screen  ┌──────────────┐  camera  ┌──────────────┐
│    Sender    │ ─────────────────────────────▶ │  Bystander   │ ───────▶ │   Receiver   │
│ (networked   │                                │ can photo-   │          │ (air-gapped  │
│ device/phone)│                                │ graph every  │          │  computer)   │
└──────┬───────┘                                │    frame     │          └──────▲───────┘
       │                                        └──────────────┘                 │
       └────────────── passphrase, over an out-of-band channel (eyes / voice) ───┘
```

- **Trusted**: the hardware and operating system of both devices, the browser itself, and the out-of-band channel that carries the passphrase.
- **Untrusted**: everything along the transfer path. A bystander can photograph every QR code and learn their order and count,
  and can also present arbitrary forged codes to the receiver.
- **The passphrase is the only secret in the system.** Once it leaks, every frame belonging to that transfer can be decrypted.
- **Assumptions**: the attacker can record every frame and compute offline without limit, but cannot plant software on either device.
  If the sender or receiver is itself compromised, no transfer protocol can help.

## 3. Components

| Part | Responsibility |
| --- | --- |
| Web page `web/` | Everything: encoding, encryption, display, scanning, decryption, verification, staging, forwarding |
| Server `qrt` | A static server that only serves the page's files. No API, no request bodies read, no logs |
| `deploy/qrt.service` | Hardened systemd unit that runs the server with least privilege |

The server accepts only GET and HEAD, serves only files with whitelisted extensions, and listens on `127.0.0.1` only by default.
Data never passes through the server: the page's content security policy sets `connect-src 'none'`, so scripts cannot send anything
via `fetch`, XMLHttpRequest, WebSocket, EventSource, or Beacon.

Every response carries a set of security headers:

| Header | Purpose |
| --- | --- |
| `Content-Security-Policy` | `default-src 'none'`; scripts and styles only from this origin; no inline scripts, `eval`, WASM, or frames |
| `Permissions-Policy` | Only this origin may use the camera, fullscreen, and clipboard write; microphone, location, payment, and the rest are disabled |
| `Clear-Site-Data: "cache", "storage"` | Sent with the index page, clearing any cache and storage previously left on this origin |
| `Cache-Control: no-store` and friends | Responses are never cached |
| `X-Frame-Options: DENY`, `frame-ancestors 'none'` | The page cannot be embedded in another page |
| `Referrer-Policy: no-referrer`, `nosniff`, COOP/CORP | Routine hardening |

## 4. The flow of one transfer

**Sender**

1. Read the content (the UTF-8 bytes of the text, or the file) and compute the content's SHA-256.
2. Generate a 16-byte random **transfer salt** and derive the transfer-specific key from the passphrase and the salt.
3. Split the content into frames; frame 0 (the manifest frame) carries the file name, length, hash, and the first chunk of data.
4. Each frame is authenticated-encrypted and fills the QR code's capacity exactly; the frames are displayed in a loop until the user stops.

**Receiver**

1. The camera reads QR text; the header is parsed, and frames are grouped into one transfer by transfer salt.
2. The key is derived the first time a salt appears (rate-limited), and each frame is decrypted and authenticated.
3. Three consecutive authentication failures with no success mark the passphrase as wrong and prompt for re-entry.
4. Once the manifest and all data frames have arrived, the content is assembled and its length and SHA-256 compared; only on a match is it delivered.
5. Files enter a "pending verification" state and can be downloaded only after the user types the check code shown on the sender.

## 5. The transfer protocol (version 1)

Multi-byte integers are big-endian throughout.

### 5.1 What is inside the QR code

The QR text is the Base45 encoding of the frame bytes, using only the 45 characters of the QR alphanumeric mode:
`0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:`.

**One intentional difference from RFC 9285**: each pair of bytes is combined big-endian into a number `v = b0 × 256 + b1`,
then written as the three digits `v % 45`, `⌊v / 45⌋ % 45`, `⌊v / 2025⌋`. A trailing lone byte is written as two digits.
Decoding is strict: any character outside the alphabet is rejected. Both ends run the same page; there are no other readers.

### 5.2 Frame layout

| Offset | Length | Field | Notes |
| --- | --- | --- | --- |
| 0 | 3 | `51 54 58` | Magic `"QTX"` |
| 3 | 1 | `01` | Protocol version |
| 4 | 1 | `02` | KDF number: Argon2id (65536 KiB, t=3, p=1) with the passphrase first reduced to canonical form. `01` is the first version: the same Argon2id, passphrase used verbatim as entered. See 5.3 |
| 5 | 16 | Transfer salt | Random per transfer |
| 21 | 4 | Frame nonce | See 5.4 |
| 25 | n | Ciphertext ‖ 16-byte authentication tag | AES-256-GCM |

A frame fills **exactly** the QR code's capacity, with no spare bytes. The 25 header bytes serve as the AEAD's additional
authenticated data (AAD).

Capacity works out as follows: let `c` be the number of data codewords for a given version and error correction level,
and `k` the bit width of the character count field (9 for version ≤ 9, 11 for ≤ 26, otherwise 13). The number of characters that fit is

```
bits  = c × 8 − 4 − k
chars = 2 × ⌊bits / 11⌋ + (bits mod 11 ≥ 6 ? 1 : 0)
frame bytes = ⌊chars × 2 / 3⌋        payload length = frame bytes − 41
```

For example, version 20, level M: `c = 669`, `chars = 970`, 646 frame bytes, 605 payload bytes.
Version 10 / M gives 207 frame bytes and 166 payload bytes.

### 5.3 Keys and IV

```
canonical form = NFKC(passphrase), upper-cased character by character, then keeping only
                 characters whose Unicode category is L (letters) or N (digits)
password  = UTF-8(canonical form)
key       = Argon2id(password, salt, m = 65536 KiB, t = 3, p = 1, length 32 bytes, version 0x13)
ivPrefix  = SHA-256("QRT frame iv v1" ‖ salt)[0..8)
```

"Upper-cased" means the default Unicode case mapping (JavaScript's `String.prototype.toUpperCase`), independent of any locale.
Case, spaces, and symbols never enter the key: `MPFX-EKB3-VBW5-5HJX`, `mpfx ekb3 vbw5 5hjx`, and `mpfxekb3vbw55hjx`
are one and the same passphrase and yield the same key. Full-width letters and digits typed with a Chinese input method
become equivalent to their half-width forms under NFKC. Input from which nothing survives the reduction (only symbols or spaces)
is not a passphrase; neither end accepts it.

The KDF number decides which form of the passphrase is used:

| Number | Passphrase used for derivation | Where from |
| --- | --- | --- |
| `02` | Canonical form | Every frame the current version sends |
| `01` | `UTF-8( NFKC(passphrase) with leading/trailing whitespace removed )`, i.e. the input verbatim | The first-commit (`b67d09c`) version; still accepted |

Both numbers share the same Argon2id parameters; only the passphrase form differs. The receiver keeps both forms of the same
passphrase ready and picks by the number in the frame header; the number is inside the AAD, so a frame with an altered number
fails authentication.

`ivPrefix` is fixed by the salt, so every transfer starts from a fresh IV space.

### 5.4 Frame nonce

The frame nonce is **not** the plaintext frame index: that would let anyone photographing the codes read their order and count
directly. It is the frame index pushed through a permutation fixed by a **key-derived mask**:

```
mask      = the first 4 bytes of an AES-256-GCM tag, where:
             key = key, IV = ( ivPrefix with every byte inverted ) ‖ 00 00 00 00
             additional authenticated data = "QRT frame nonce mask v1", empty plaintext
masked    = index XOR mask
nonce     = big-endian mix32(masked)
```

`mix32` is a fixed 32-bit bijection (every step is invertible, so distinct frame indices always yield distinct nonces):

```
x ^= x >>> 16
x  = (x × 0x21f0aaad) mod 2³²
x ^= x >>> 15
x  = (x × 0x735a2d97) mod 2³²
x ^= x >>> 15
```

Because the mask comes from the key, only the two ends can map a nonce back to its frame index; the receiver does not even need
to — the real frame index sits inside the ciphertext. The inverted IV prefix guarantees the mask-deriving IV can never coincide
with any frame's IV.

The final pass through `mix32` exists because a bare XOR with the mask would bunch neighbouring frames' nonces together:
the nonces of frames 0 through 9 would all land in the same block of 16 values, effectively displaying the frame numbering
to the bystander.

### 5.5 Plaintext

Every frame's plaintext **fills** the capacity, padded with zero bytes, and is encrypted together with the rest:

| Offset | Length | Field |
| --- | --- | --- |
| 0 | 2 | Frame index (0 = manifest frame) |
| 2 | 2 | Total frame count |
| 4 | 1 | Frame type: `00` manifest, `01` data |
| 5 | … | Frame body |
| … | … | Zero padding up to the plaintext length |

**Manifest frame** (index 0) body. It also carries the first chunk of data, so short content such as a wallet address
needs only a single QR code:

| Length | Field |
| --- | --- |
| 1 | Content type: `01` text, `02` file |
| 1 | File name length n |
| n | File name, UTF-8 (empty for text) |
| 8 | Content length in bytes, 64-bit |
| 1 | Hash algorithm: `01` = SHA-256 |
| 1 | Hash length h |
| h | SHA-256 of the content |
| 2 | First chunk length L |
| L | First chunk of the content |

**Data frame** (index ≥ 1) body:

| Length | Field |
| --- | --- |
| 2 | Chunk length L |
| L | Next chunk of the content |

Let `s` be the bytes the manifest frame has left after the file name; every chunk is then `s` bytes (the last may be shorter),
and frame i carries content bytes `[i × s, (i+1) × s)`. The receiver never needs to know `s`: it concatenates the chunks in
index order and checks the manifest's length and hash.

**Why the padding must be zeros.** The sender loops over the frames and keeps only the most recent few ciphertexts in memory,
re-encrypting the rest each round. That is, the same frame is encrypted many times under the same nonce. AES-GCM never permits
the same key and nonce to encrypt two different plaintexts — the difference of two such ciphertexts would expose where the
content ends and the padding begins, and authentication would fail with it. The plaintext therefore must be deterministic:
the same frame encrypts to byte-for-byte the same output every time. The receiver accepts only all-zero padding, and any other
padding is discarded as malformed.

### 5.6 Encryption

```
IV   = ivPrefix ‖ nonce          (12 bytes)
AAD  = the frame's first 25 bytes
ciphertext = AES-256-GCM(key, IV, AAD, plaintext), with a 128-bit authentication tag appended
```

Keys exist as non-extractable `CryptoKey` objects: the sender's can only encrypt, the receiver's can only decrypt.

### 5.7 Receiver rules

- Wrong magic or length under 46 bytes: treated as an unrelated QR code and silently ignored.
- Unknown protocol version or KDF number: the user is told it comes "from a newer version" or is "unsupported"; no parsing is attempted.
- Frames sharing a salt belong to one transfer; at most 6 transfers are tracked at a time.
- If a transfer suddenly produces a frame with a different KDF number, the derived key is discarded and re-derived for the new number
  (counted against the rate limit below).
- Key derivation is capped at 8 per minute, so bystanders presenting forged codes cannot keep the machine busy with expensive computation.
- Three consecutive authentication failures with no success: the passphrase is declared wrong, the key is dropped, and re-entry awaited.
- The total frame count must be consistent throughout; the manifest may appear only at index 0; a data frame's index may not be 0;
  the first chunk may not exceed the content length; the padding must be all zeros. Violating any of these voids the whole transfer.
- A manifest declaring more than 64 MiB of content, or chunks accumulating beyond 64 MiB: abandoned.
- File names are sanitised before display and download: only valid UTF-8 is kept, control characters, bidirectional controls,
  and path separators are removed, leading dots and whitespace are stripped, and the name is capped at 120 characters.
- When everything has arrived, the SHA-256 is recomputed and compared with the manifest; a mismatch destroys the content and reports an error.

### 5.8 Interoperability test vectors

The following values let an independent implementation check itself against this project byte for byte.
The passphrase is a test string, not a credential for any system.

```
passphrase       "unit-test pass phrase"
transfer salt    000102030405060708090a0b0c0d0e0f

canonical form   UNITTESTPASSPHRASE                    (KDF number 02)
Argon2id key     14a6498a6a0a0067a67aa586a81a5f5292dd9e4df45159eaef2d3c286d12ee43
v1 verbatim      "unit-test pass phrase"               (KDF number 01)
Argon2id key     83e12a74ac11d4b92c3710f5001ec48999e5d6f8d5b8eb70a4c717f24d5a176c
IV prefix        284af1915dc7278f
nonce mask       f90c85ed
mix32(1)         86d2fa73
mix32(deadbeef)  2a2acaf2
```

Both Argon2id results were checked against `golang.org/x/crypto/argon2`; the mask was checked against OpenSSL's AES-256-GCM.

One whole frame: text `interop test vector` (19 bytes), QR version 10, error correction M (207 frame bytes, 311 characters),
KDF number `02`, with the passphrase and salt above.

```
content SHA-256  893172dfdcad692fac4bece098717fc451d4da2e054b694bc8e64f0c67361336
frame SHA-256    70c6af50412984e9e8573433f17122777933165f50e79152f23e9c914502ccd2

frame (hex)
5154580102000102030405060708090a0b0c0d0e0f6a61e4b89a409bf707b0de
55e4ae4ac6e6568cd023f0e63086eb8fff5cde5debc29aff091c31a0db82693e
bd55f0b2a25ee8c8a09e5d0c6657cd9afded53c7015954bd533d666df48c0660
f5a8c0a5541bb56e93af330175516d0b7432cf608f6bc48414d5403b0cae4f59
e5421286d6b8ee9430f4465856c4a0d29114d943433828b1dbeebe264c13711b
e4c78fa0daf623e64017261498f44ae2e8d31c020ab6371841a9438df7795e0b
99ff9510daf3e673e1a57e7b545f9f
```

Because frames carry no random padding, this frame is fully deterministic. The tests rebuild it step by step from the rules
in this section, using OpenSSL alone, and feed it to the receiver.

## 6. Why these cryptographic choices

**Argon2id, 64 MiB, 3 passes.** Everything inside the QR codes except the passphrase is public, so the only attack is guessing
the passphrase offline. Argon2id is the passphrase-derived function recommended by RFC 9106 and is unfriendly to GPUs and ASICs.
These parameters need 64 MiB of working memory, read and written in full 3 times, taking a fraction of a second on a desktop CPU:
a moment's wait for a legitimate user, a price paid on every single guess by an attacker. Derivation happens once per transfer,
not once per frame.

**A fresh random salt per transfer.** Send the same passphrase with the same content twice, and the ciphertexts are unrelated;
the mask and the IV prefix change with the salt too.

**Case-insensitive passphrases, symbols don't count.** A concession to usability that does not reduce strength: the passphrases
the page generates contain only 31 symbols with no case distinction to begin with, and their 79 bits of entropy are intact;
custom passphrases have their strength estimated on the reduced form, so extra symbols or mixed case never raise the estimate,
and never lend false confidence. The cost runs the other way — `Password!` and `password` count as the same passphrase,
so a guesser need not try those variants; but they were never additional entropy to begin with: common password lists, length
discounts, and strength estimation all operate on the reduced form.

**Weak passphrases are allowed, but only after confirmation.** A passphrase under 8 letters or digits, present in common password
lists, or estimated below 48 bits is flagged as a warning (no longer an error); after "Start transfer" the estimated strength and
its consequences are explained, and the person operating the machine decides. The protocol layer requires the caller to declare
"confirmed" explicitly, so nothing outside the interface can quietly send anything under a weak passphrase. The reason is usability:
in a controlled setting, a one-time short passphrase handed over out of band sometimes fits the actual workflow better than forcing
long passphrases. The risk is laid out in section 8, item 1; allowing it after confirmation did not make it smaller.

**AES-256-GCM, per-frame authentication.** Every frame carries its own authentication tag; a frame altered by a single bit is
rejected, and corrupted data is never spliced into a file. The header is AAD, so version, KDF number, and nonce cannot be altered
either. WebCrypto is the browser's own native implementation; no third-party cryptographic code is involved.

**Constant frame length.** Plaintext fills the whole frame capacity; there is no length field. The QR codes for a 19-byte text
and a 554-byte text are identical in every observable part, and no frame reveals itself as the last one.

**Frame indices are opaque.** See 5.4.

**Nonces are never reused.** Each frame index maps to exactly one plaintext, and `mix32` is a bijection, so no two frames in a
transfer share a nonce; the mask derivation uses a reserved spot in the IV space. This is a precondition of GCM security, and the
tests include a dedicated case: looping a transfer larger than the cache repeatedly must leave every frame byte-for-byte unchanged,
with one ciphertext per nonce.

## 7. Human verification of the check code

The receiver never displays a received hash on its own; the user must look at the **sender's** screen and type the check code
shown there (the first and last 4 hex digits of the SHA-256). The hash comes first, the typing second, so "copying the receiver's
number" is impossible.

What it guarantees: what the receiver decrypted hashes identical to what the sender originally read in.
This step guards against scanning the wrong transfer, assembling frames from an old session, and errors in transit.

What it does **not** guard against:

- A sender that is itself compromised. The QR codes and the check code on its screen change together, and the receiver cannot tell.
- An attacker free to choose the content. The first and last 4 hex digits give 32 bits; finding a different content with the same
  first and last 4 digits takes about 2³² tries. For high-value content, expand both ends' full SHA-256 and compare group by group.

## 8. Known limitations and residual risk

1. **Passphrase strength decides everything.** Strength estimation is heuristic; it cannot recognise dictionary words or names.
   Use the page's one-time passphrases (about 79 bits). A leaked passphrase means the whole transfer's content leaks, and there is
   no forward secrecy: frames photographed earlier can be decrypted later.
   **The page allows weak passphrases after confirmation**, and whoever photographs the codes may guess without limit:
   no rate limit, no network needed, each guess constrained only by Argon2id's runtime. At the measured ~0.25 seconds per
   derivation on this machine:

   | Passphrase | Average guesses | Single-core time |
   | --- | --- | --- |
   | 4 digits | ≈ 5 thousand | ≈ 20 minutes |
   | 6 digits | ≈ 500 thousand | ≈ 35 hours |
   | 8 digits | ≈ 50 million | ≈ 145 days |

   Multiple cores shrink these by the core count, and a purpose-optimised native implementation is several times faster than
   in-page JavaScript. Short passphrases suit only content of low value, or codes that no bystander can photograph.
2. **No replay protection.** If a passphrase is reused, previously recorded frames can be replayed verbatim, and the receiver
   will accept them as that original content. One-time passphrases are the defence against replay.
3. **The frame count is public.** Anyone who watches one loop can count how many QR codes a transfer has, learning which band
   the content size falls into (about 554 bytes of granularity at the default settings). This is inherent to looping frames of
   fixed length.
4. **Frame order is hidden, not encrypted.** The mask is 32 bits; someone holding every frame can brute-force it in about 2³²
   operations and recover the indices. Order itself carries no content, but if that is unacceptable, the protocol must change.
5. **Residue at the endpoints is beyond the page.** Downloaded files are written to disk; copied content stays in the clipboard,
   and some systems' clipboard history preserves it; the browser engine's internal copies, the operating system's swap space,
   and hibernation files are all out of reach. The page zeroes every buffer it holds when done, but that is best effort.
6. **The content security policy cannot govern navigation.** If the page's scripts themselves are compromised, data can be carried
   out by a redirect, and CSP cannot stop it. Every user-sourced string the page displays goes through `textContent` only,
   and tests enforce that.
7. **The server has no access control.** It is plain HTTP, facing the loopback interface only. Other programs on the same machine
   can open the page too.
8. **Browser extensions, screen recording, and malware** all see plaintext; this is outside the project's protection.
9. **The Argon2id module has not been audited by Cure53.** @noble/hashes' 2022 audit does not cover the argon2 module.
   This project checked it against RFC 9106 test vectors and Go's independent implementation, which is no substitute for an audit.
10. **No independent third-party security audit has been performed.**

## 9. The page's data lifecycle

- **In memory, and only in memory.** No cookies, localStorage, sessionStorage, IndexedDB, Cache Storage, or Service Worker,
  and the page never uses the File System Access API either. Tests read the source and check these one by one.
- **Masked by default.** Passphrases and received text are masked by default; switching to another window or tab re-masks them.
- **Auto-wipe.** 15 minutes of inactivity destroys everything by default (with a 1-minute warning); never fires mid-transfer
  or mid-scan.
- **Leave protection.** With content in the staging area or input in progress, refreshing and closing the page ask first.
  A lone passphrase does not count as "work" and does not prompt.
- **Destruction means zeroing.** Deleting or clearing staging items overwrites their byte buffers with zeros; items still being
  read by a forwarding session are zeroed once no longer read. Leaving the page (`pagehide`) destroys everything likewise.
- **Settings are not saved.** Every setting lasts only for the current page visit.

## 10. Deployment hardening

- The server listens on `127.0.0.1` only, answers only GET and HEAD, never reads request bodies, and writes no logs.
- The systemd unit runs the server as a dynamically allocated temporary user with an empty `CapabilityBoundingSet=`, enabling
  `NoNewPrivileges`, `ProtectSystem=strict` (read-only file system), `ProtectHome`, `PrivateTmp`, `PrivateDevices`,
  `MemoryDenyWriteExecute`, a system call filter, and address family restrictions. Tested on systemd 257: the service runs normally,
  the process's effective capability set is empty, the seccomp filter is active, and `systemd-analyze security qrt` rates the
  overall exposure 1.2 (OK).
- Only the application's own files are embedded in the binary. The build checks "the binary's contents = the source directory";
  state files that dev tools write next to the sources never make it into the binary.

## 11. Verification

**Automated tests** (`make test`): 134 Node cases and 9 Go cases, including

- Protocol: round trips, out-of-order frames, duplicates, unrelated QR codes mixed in; flipping any single byte of a frame means
  it is never accepted as that frame; forged manifests, chunks, lengths, and padding; looping a transfer larger than the cache
  repeatedly leaves every frame byte-for-byte unchanged; a frame rebuilt from the written specification with OpenSSL alone is
  accepted by the receiver.
- Passphrases: interoperability between any case and symbol variants on the two ends (full-width characters included);
  version-1 frames are still received, frames with an altered KDF number are rejected; an unconfirmed weak passphrase cannot be
  sent, a confirmed one arrives as usual.
- QR codes: the capacity table agrees with the encoder for all 160 version × error-correction combinations; real encode-then-decode
  round trips; decoding with noise.
- Passphrase normalisation and strength estimation, Argon2id's RFC test vectors, and checks that the page stores nothing,
  contacts no network, dynamically evaluates no code, and uses no weak randomness.
- Go: the static server's status codes and response headers; the embedded content is complete and byte-for-byte identical to the
  source directory.

**Real browser** (Chromium-based, build of 2026-12-10): passphrases decrypted when typed with different case and symbols on the
two ends, one-time codes and custom passphrases each tried; 7-frame text through the camera channel arrived character-for-character
identical, 7 distinct QR codes sharing one salt with distinct nonces; symbols-only input was rejected as not a passphrase; the weak
passphrase asked for confirmation first — cancelling sent nothing, confirming arrived as usual; the wrong passphrase was rejected;
the frame header's KDF number was `02`. Version compatibility was exercised per the two numbers in 5.3: the first commit's page
sending to the current page — typed verbatim it was received, a different case was rejected with an explanation; the current page
sending to the old page — the old page reported it as unsupported. The page set no cookies and held no storage.
The camera was simulated with a canvas-fed video stream; no physical camera was used.

File transfers arriving byte-identical in the downloaded content, wrong check codes being rejected, and a 10-frame file showing
only 10 distinct QR codes across 244 reads were verified on the build from before the passphrase rules changed; that code has not
changed since.

**Linux**: the amd64 and arm64 binaries started as unprivileged users in Debian 13 containers; all 48 of the page's files were
byte-identical to the sources; POST returned 405; path traversal returned 404. arm64 ran natively; amd64 ran under instruction
emulation in an arm64 container and has never run on a real x86_64 machine. The systemd unit ran correctly on the container's
systemd 257 (a build from before the passphrase rule change; the server code has not changed since).

**Not verified**: physical cameras and real phone browsers; Firefox (the jsQR path without a native decoder has automated tests
only); the systemd service on a real Ubuntu host; real clipboard writes.

## 12. Protocol versioning and compatibility

The frame header carries a protocol version (`01` now) and a KDF number (`02` for newly produced frames, `01` still accepted);
the manifest carries a hash algorithm number (`01` = SHA-256 now). On unknown values, the receiver asks the user to upgrade
rather than guessing at their meaning.

- Changing the frame layout, the plaintext format, the nonce rules, or the padding rules (the padding content included) requires
  a new **protocol version**.
- Changing the key derivation function, its parameters, or the form of the passphrase before derivation requires a new
  **KDF number**; the old number keeps being accepted, so after a receiver upgrades, senders that have not upgraded can still
  send in.

The KDF number moving from `01` to `02` is the latter kind of change. For behaviour when the two ends' versions differ, see the
README's [version compatibility](../README.md#version-compatibility).

## 13. Third-party code

The three libraries sit directly in `web/vendor/`; the SHA-256 of every file is recorded in `MANIFEST.json`, checked by
`npm run verify:vendor` and by the tests: qrcode-generator 2.0.4 (MIT), jsQR 1.4.0 (Apache-2.0), @noble/hashes 2.5.0
(MIT, only the 6 files Argon2id needs). The cryptographic operations themselves use the browser's own WebCrypto, not
third-party code.

## 14. Reporting security issues

Please do not disclose details in a public issue. Contact the repository owner privately first, and discuss publicly only
after a fix has been confirmed.
