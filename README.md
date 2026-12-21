# QR Transfer (隔网传码)

<p align="right">
  <strong>English</strong> · <a href="README.zh-CN.md">简体中文</a>
</p>

Move text or files onto a computer that **has no network connection and forbids USB drives and every other storage device**, using nothing more than a screen and a camera:
one device turns the content into a series of **QR codes**, and the other scans them with its camera.
Nothing has to be typed on the receiving side unless you choose to protect the transfer with a one-time passphrase.

> Air-gapped text and file transfer over QR codes: unencrypted by default, or protected with a one-time passphrase.
> The page is a static single-page app; all cryptography runs in the browser, and nothing is ever stored.
> [Security design and protocol specification](docs/SECURITY.md).

The typical setting is a controlled trading computer: wallet addresses, identity details, configuration snippets, or small files need to be brought in from the outside,
while the machine itself is offline with storage devices disabled. QR codes are a one-way optical channel; no network is ever involved.

## Three ground rules

1. **The page never stores anything.** No cookies, local storage, cache, or service worker; content exists only in memory
   and is destroyed on refresh or close. The page also ships a strict content security policy: scripts may load only this page's own files,
   and no request of any kind can be made — `fetch`, WebSocket, and every other channel are off limits.
2. **The server is only a static file server.** No API, no request bodies are read, no logs are kept, and by default it listens on the local loopback interface only.
   Its sole purpose is letting a browser open the page; data never passes through it.
3. **Nothing is encrypted unless you ask for a passphrase; when you do, all of it happens in the browser.**
   By default the codes carry the content in the clear: there is no passphrase, nothing to type, and anyone who can photograph the codes can read them.
   Choose "Passphrase" and the passphrase is stretched into a key with Argon2id, every frame is authenticated-encrypted with AES-256-GCM,
   and without the passphrase someone who photographs the QR codes can still read nothing.
   Either way, a received file becomes downloadable only after a human confirms the check code.

## How to open the page

The page is fully static; any of the three will do:

| Device | How |
| --- | --- |
| Offline Linux / Ubuntu (the controlled computer) | Install a single static executable — see [the next section](#deploying-on-an-offline-linux) |
| macOS / any dev machine with Go | `make build` and run `./dist/qrt`, or simply `make run` |
| A phone or another computer | Put the `web/` directory on any static server. The page has no backend dependency |

**Cameras and HTTPS:** a browser only lets `localhost` or HTTPS pages touch the camera.
So `http://127.0.0.1:8765` gets the camera; other devices on the LAN opening the page over plain HTTP
can only **send** (display QR codes) or upload a screenshot through "decode a QR image" — live scanning is unavailable there.
To scan from a phone, open the page over HTTPS.

## Deploying on an offline Linux

The executable embeds the entire web application; the target machine needs **no Go, no Node, and no dependencies at all**.

```bash
# 1. Build on a machine with network access (Go 1.22 or newer)
git clone https://github.com/muzian666/qr-code-transfer.git
cd qr-code-transfer
make linux checksums
ls dist          # qrt-linux-amd64  qrt-linux-arm64  SHA256SUMS

# 2. Carry the files to the offline machine through your organisation's approval process; verify, then install
#    (needed: the binary, SHA256SUMS, and deploy/qrt.service from the repository)
sha256sum -c --ignore-missing SHA256SUMS      # should print OK

# 3. Install and start
sudo install -D -o root -g root -m 0755 qrt-linux-amd64 /opt/qrt/qrt
sudo install -D -o root -g root -m 0644 qrt.service /etc/systemd/system/qrt.service
sudo systemctl daemon-reload
sudo systemctl enable --now qrt
systemctl status qrt --no-pager

# 4. Open it in this machine's browser
xdg-open http://127.0.0.1:8765
```

Notes:

- `SHA256SUMS` travels with the binary and only guards against corruption in transit. To confirm the file has not been swapped,
  compare the hashes through a second channel (for example the `sha256sum` output on the build machine).
- `deploy/qrt.service` is a hardened systemd unit: the service runs as a temporary user, holds no capabilities,
  is confined by a system call filter, and sees the file system read-only. `systemd-analyze security qrt` rates the overall exposure 1.2 (OK).
- By default the server listens on `127.0.0.1:8765` only, so only this machine can open the page. If other LAN devices genuinely need it,
  start with `-addr 0.0.0.0:8765`; the program prints a warning. Beyond transport encryption the page then has no access control.
- Without systemd it also runs directly: `/opt/qrt/qrt` (add `-open` to open the browser too).
- If nothing can be installed at all, running `python3 -m http.server 8765 --bind 127.0.0.1` inside the `web/` directory also serves the page.
  This is the fallback of last resort: `index.html` carries its own content security policy, but the server-issued
  `Clear-Site-Data`, `Permissions-Policy`, and similar response headers are missing.

## Usage

### Interface language

The interface comes in English and Chinese. It opens in the browser's language, and the header button (`EN` / `中文`)
switches between the two on the spot: the shell and the start or sending screen are rebuilt at once (a draft on the
sending form survives), while the receive and sending-stage screens pick the new language up the next time they are
opened, so that a scan or a running transfer is never disturbed. Like every setting, the choice is held in memory
only — a refresh returns to the browser's language.

### Sending

1. Pick "Send" on the home page, then choose **text** (paste the content) or **file** (pick or drag).
2. Choose the protection.
   **Not encrypted** is the default: there is no passphrase and the receiver only scans. The page says so, because it means that anyone who can
   photograph the codes can read them, and anyone who can show a code to the receiver's camera can put content there.
   **Passphrase** asks for one on the receiving side. The choice lasts while the page is open and can also be made in the settings dialog.
3. With a passphrase, it defaults to a freshly generated one-time code shaped like `XXXX-XXXX-XXXX-XXXX` (about 79 bits of entropy).
   You can replace it with your own. Passphrases are **case-insensitive**, and spaces and symbols (such as `-`) are ignored:
   `MPFX-EKB3-VBW5-5HJX` and `mpfx ekb3 vbw5 5hjx` are the same passphrase.
4. When a passphrase is short or weak, the page shows an estimated strength under the passphrase field and asks for one more confirmation
   after you press "Start transfer"; after confirming, the transfer goes ahead anyway. An input made only of symbols,
   without a single letter or digit, does not count as a passphrase.
5. Press "Start transfer". The QR codes **loop until you press "End transfer"** — the channel is one-way,
   the sender cannot know whether the receiver has finished; watch the receiver's screen.

The content's **check code** (the first and last 4 hex digits of its SHA-256) is displayed on screen at the same time; the receiver must match it.

### Receiving

1. Pick "Receive" on the home page, press "Start scanning", and point the camera at the sender's QR codes.
2. A transfer that is not encrypted needs nothing more. For an encrypted one, type the passphrase shown on the sender's screen and press Enter to confirm.
   Scanning first and typing the passphrase later also works. Any letter case is fine; spaces and symbols may be omitted.
3. Multi-frame content is split into segments, deduplicated, and reassembled out of order automatically; scanning the same frame twice is harmless.
   A wrong passphrase reports "incorrect passphrase"; just enter it again.

What arrived without a passphrase is marked "not encrypted" on the item and in the staging area. Nothing shows where such content came from,
so compare the check code with the sender's screen before you copy, forward, or trust it.

Without a camera, use "decode a QR image" and upload a screenshot. That path suits single-frame content (a wallet address, say);
multi-frame content would need a screenshot per frame, which is not practical.

### Version compatibility

The passphrase reduction rules changed once: the first commit (`b67d09c`) used the passphrase exactly as entered for key derivation,
and every later version is case-insensitive, ignores symbols, and marks new frames with KDF number `02`. When the two ends differ:

| Sender | Receiver | Result |
| --- | --- | --- |
| New | New | Passphrases are case- and symbol-insensitive |
| Old | New | Receiving works, but the passphrase must be typed **exactly** as the old sender's screen shows it (case and symbols included); when it fails, the receiver explains that the transfer came from an old version |
| New | Old | The old receiver reports "the scanned QR code uses a key derivation method this machine does not support" and cannot receive; upgrade the receiver first |

Transfers without a passphrase arrived in v0.3.0 (frame kind `00`). A receiver from before it, up to and including release v0.2.0, gives the same
"key derivation method this machine does not support" report and receives nothing: upgrade the receiver first.

Matching versions on both ends is the least trouble.

### Verify, download, and copy

- **Files** arrive in a "pending verification" state, encrypted or not. Press "Verify check code" and type the first and last 4 digits as shown on the sender's screen;
  once they match, "Download file" appears. Both ends can expand the full SHA-256 for a stricter comparison.
- **Text**: press "Show" to view and "Copy" to place it on the clipboard. Verifying the check code is optional, and the page recommends it for
  a transfer that was not encrypted.

### Staging area and relaying

Received content lands in the **staging area** (top right), where it can be:

- **Forwarded**: turned into QR codes for the next device, under whichever protection is chosen there (not encrypted by default).
  The content is unchanged, and so is the SHA-256.
- **Deleted**, or **all cleared**: the corresponding memory is zeroed immediately.

That is the two-hop recipe: the networked computer shows QR codes → the phone scans them → the phone "forwards" from its staging area →
the controlled computer scans the phone's screen.
Each hop that uses a passphrase uses its own one-time passphrase, so the first hop's codes cannot decrypt the second hop.

### Destruction

- "Wipe" at the top right: after confirmation, the staging area, passphrases, and current input are destroyed immediately.
- Auto-wipe when idle: 15 minutes by default, switchable to 5 / 30 / 60 minutes or off in settings; never fires while a transfer or scan is in progress.
- Switching to another window automatically re-masks displayed text and passphrases (can be turned off in settings).
- With unfinished work, refreshing or closing the page asks for confirmation first.

## Security notes

The details, the threat model, and the complete protocol specification are in [docs/SECURITY.md](docs/SECURITY.md).

- **By default, nothing is encrypted.** Anyone who can photograph the screen, or show a QR code to the receiver's camera, can read what is being
  transferred or put their own content in its place. The page says so wherever the choice is made, and marks what arrived that way.
  The check code is then the only link between what was received and the sender's screen. Use a passphrase for anything that must stay secret
  or must be certain to have come from you.
- **In an encrypted transfer the passphrase is the only secret.** Everything else inside the QR codes is public; whoever photographs them can only guess the passphrase offline.
  The Argon2id parameters (64 MiB, 3 passes) make every guess slow. Always use the one-time passphrases the page generates.
- **Case-insensitivity and ignored symbols do not reduce strength; a weak passphrase does.** Generated passphrases never had a case distinction to begin with,
  and strength is estimated on the reduced form, so typing extra symbols does not make a passphrase any harder to guess.
  For usability, the page allows short or weak passphrases after confirmation, and the cost falls on that one transfer: whoever photographs the codes
  may guess without limit. A 4-digit passphrase takes about 5 thousand guesses on average; at the measured ~0.25 seconds per derivation on this machine,
  that is roughly 20 minutes on a single core, and a few minutes with several cores; 6 digits average about 500 thousand guesses, roughly 35 hours single-core.
  The weaker the passphrase, the shorter that wait.
- **In an encrypted transfer every frame is authenticated-encrypted.** Frames that were tampered with, truncated, or belong to another transfer are dropped,
  and a frame of another kind cannot disturb a transfer once it has started.
  Once all frames have arrived, the content's SHA-256 is compared as well. Without a passphrase the SHA-256 is compared just the same, but anyone could
  have computed it: it catches damage and mistakes, not forgery.
- **What a bystander can see in an encrypted transfer:** the QR code size and error correction level, how many distinct codes one transfer has (count one loop),
  and timing. Not the content type, the file name, or the content length. Frame order is hidden behind a 32-bit mask rather than exposed directly;
  the mask does not resist brute force, though order itself carries no content. In an unencrypted transfer they can see everything.
- **The check code exists for a human to confirm "what was received is what was sent".** It guards against picking up the wrong transfer, scanning the wrong thing,
  and transmission errors — not against the sender itself being tampered with; for high-value content compare the full SHA-256 on both ends.
- **The page cannot govern what happens outside the page.** Downloaded files land on disk; copied content enters the clipboard;
  the browser's own memory management and the operating system's swap space are beyond the page's reach. Follow your organisation's rules for downloads and copies.

## Capacity and limits

| QR size | Version | Modules | Payload per frame at error correction M, with a passphrase | Without one |
| --- | --- | --- | --- | --- |
| Small | 10 | 57×57 | 115 B | 131 B |
| Medium | 15 | 77×77 | 308 B | 324 B |
| Large (default) | 20 | 97×97 | 554 B | 570 B |
| Extra large | 26 | 121×121 | 936 B | 952 B |
| Maximum | 40 | 177×177 | 2168 B | 2184 B |

- The error correction level is selectable among L / M / Q / H; higher levels survive more damage but carry less per frame.
  An unencrypted frame carries 16 bytes more than an encrypted one, because it has no authentication tag.
  The "Small" size lacks capacity at Q or H with a passphrase, and at H without one, so it cannot be used there.
- At the default settings each frame stays on screen for 250 milliseconds, about 2 KB/s; a 1 MB file takes roughly 8 minutes.
  This tool is built for addresses, keys, configuration, and small files — not large ones.
- Per-transfer caps: 256 KiB of text, 64 MB per file, at most 65535 frames. File names run at most 120 characters; the excess is truncated.
- The staging area holds at most 20 items and 256 MB in total.

## Build and test

Go 1.22 or newer is required; running the tests needs Node 20.19 or newer. There is no `npm install` and no front-end build step.

```bash
make test              # Node tests + Go tests
make all checksums     # three static binaries (this machine, linux/amd64, linux/arm64) + SHA256SUMS
npm run verify:vendor  # verify every third-party file
```

The Node suite totals 147 cases covering the protocol in both kinds of transfer, QR encoding and decoding, the capacity table, the passphrase policy, receive sessions, and UI flows;
the Go tests cover the static server's behaviour and response headers, plus "the binary's contents are byte-for-byte identical to the source directory".
The protocol also ships a set of **interoperability test vectors**: key derivation for both passphrase forms was cross-checked against Go's `x/crypto/argon2`,
and a whole frame of each kind, encrypted and unencrypted, can be rebuilt from the specification alone.

## Directory layout

```
cmd/qrt/              server entry point
internal/server/      static file server and security response headers
embed.go              embeds web/ into the binary (the application's own files only)
web/                  the web application, vanilla ES modules
  assets/js/protocol/ frame format, cryptography, passphrase policy, send/receive sessions
  assets/js/qr/       capacity computation, encoding and rendering, camera and image decoding
  assets/js/ui/       the interface
  assets/js/core/     staging area
  vendor/             third-party libraries and their verification manifest
deploy/qrt.service    systemd unit file
tests/                Node tests
tools/                third-party library verification tools
docs/SECURITY.md      security design and protocol specification
```

## Third-party libraries

All of them sit directly in `web/vendor/`, so the page works offline with no CDN. Every file matches the SHA-256 recorded
in [`web/vendor/MANIFEST.json`](web/vendor/MANIFEST.json).

| Library | Version | License | Used for |
| --- | --- | --- | --- |
| [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) | 2.0.4 | MIT | generating QR codes |
| [jsQR](https://github.com/cozmo/jsQR) | 1.4.0 | Apache-2.0 | decoding QR codes (the fallback when the browser has no native decoder) |
| [@noble/hashes](https://github.com/paulmillr/noble-hashes) | 2.5.0 | MIT | Argon2id key derivation |

## Verification status

In a real browser (Chromium-based), against freshly built binaries, with the camera simulated by a canvas-fed video stream (no physical camera was used):

- **Unencrypted by default**: the sending page opens with "not encrypted" chosen and says what that means; one click brings the passphrase back,
  and another takes it away again. A transfer sent that way needs nothing typed on the receiver: a single-frame text arrived in 1.9 seconds
  and a 7-frame one in 2.2 seconds, character for character identical. Its frames carry kind `00`, and the text can be read straight out of the code.
- **Marked at both ends**: the sending screen shows an amber "not encrypted" notice instead of a passphrase; the received item carries a "not encrypted"
  chip, and the page asks for the checksum to be compared. The settings dialog offers the same choice, and a sending page behind it follows once the dialog closes.
- **With a passphrase**: the same 7-frame text, sent under a one-time code typed in lowercase with spaces, arrived in 3.0 seconds.
- **Version compatibility**: the released v0.2.0 page, shown an unencrypted code, reports an unsupported key derivation and receives nothing.
- The page set no cookies and used no storage whatsoever.
- The Linux binaries (amd64 and arm64) ran as unprivileged users in Debian 13 containers; all 48 files the server provides of the page were byte-identical
  to the sources, POST returned 405, and path traversal returned 404.

The weak-passphrase confirmation and the first commit's frames still being received are covered by the automated tests on this build;
they were last exercised in a real browser on an earlier one. So were file transfers arriving byte-identical in the downloaded content,
wrong check codes being rejected, and the hardened systemd unit running correctly under systemd 257.

**Not yet verified:** physical cameras and real phone browsers; Firefox (the built-in decoder path is covered by automated tests only);
the systemd service on a real Ubuntu host; real x86_64 hardware (the amd64 binary ran under instruction emulation in an arm64 container);
real clipboard writes. The project has also not been through an independent third-party security audit.
