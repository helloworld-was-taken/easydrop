# EasyDrop — Project Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Each task is numbered, written in RED-GREEN order, and ends with the commit that lands it. The manual checklist at the end of each phase uses checkbox (`- [ ]`) syntax.

**Goal:** Build a browser-based, no-install, no-login tool that moves files from a phone to an untrusted shared computer directly over WebRTC, with an honest threat model and a metadata scrubber that runs before anything leaves the phone.

**Architecture:** React + TypeScript PWA (phone side and PC side are the same app) talks directly to the other device over a WebRTC data channel. A small Node.js + TypeScript server does three jobs only: introduce peers, hold short-lived session records, and (later) store encrypted relay blobs with a TTL. The server also serves the frontend and runs coturn TURN on the same box. All file bytes are encrypted in the browser with AES-GCM; the server only ever sees ciphertext.

**Tech Stack:** React 19 + TypeScript + Vite (frontend), Node.js 22+ + Express + socket.io (server), SQLite via Node's built-in `node:sqlite` (database), Web Crypto API only (crypto), coturn (TURN), Caddy (HTTPS), Docker Compose (deploy), Vitest + Playwright (tests).

**Spec:** This file *is* the spec. It is the single source of truth for the whole project.

---

## Context

You are a beginner developer and cybersecurity student. You want a privacy-first tool for moving files between your phone and an untrusted shared computer (a college lab PC) — no logins, no installs, no cables, no leftover traces.

Why this is not "just another file sender": WhatsApp Web, Drive and email all demand a login, leave session traces and cached data on the machine you do not control. A USB cable exposes the phone to malware and is often physically blocked. Bluetooth is slow, restricted on iOS, and absent on many lab PCs. Every existing tool (PairDrop, LocalSend, Send Anywhere, Magic Wormhole) solves *transfer*. None of them solve *hygiene on the host you do not own*, and none of them scrub metadata out of the file before it travels.

The gap you are filling: the file content is invisible to the server, the PC keeps nothing unless the user clicks Save, the file is scrubbed of metadata before sending, and the app tells the truth about what it cannot protect.

### What we are building, in one paragraph

A Progressive Web App. One side (say, the PC) opens the app and creates a session. The app shows a QR code and a short 6-character code. The phone scans the QR with its **native camera app** (no in-app camera, no permission prompt, no trace on the phone) and joins. The two browsers talk to each other directly through a WebRTC data channel — file bytes never pass through the server. The server only introduced them and will delete the session record when it expires. Files are encrypted in the browser with AES-GCM using a key derived from the QR secret and (optionally) a password the user typed. Before sending, the phone can strip EXIF/GPS from images, convert HEIC to JPEG, clear author/creator/producer from PDFs, and strip comments/tracked changes/custom properties from DOCX — then show the user exactly what it removed. The receiver never auto-opens anything; it shows a preview and a Save button. A panic button burns everything instantly.

### Different from existing tools

| Tool | Missing from it |
|---|---|
| PairDrop / Snapdrop | No metadata scrubbing, no host-hygiene story, no threat model |
| LocalSend | Needs a client install on the PC (fails the "no install on a lab PC" rule), no scrubber |
| Send Anywhere | Server sees and stores your file, accounts, traces |
| Magic Wormhole | CLI only, no browser, no scrubber, no UI |

### Confirmed decisions from you

| Decision | Answer |
|---|---|
| Frontend | React + TypeScript (Vite) |
| Backend | Node.js + TypeScript (Express + socket.io) |
| Hosting | Oracle Cloud Always Free VPS (one box: app + signaling + coturn + Caddy) |
| Devices available | iPhone (Safari), Android phone (Chrome), Windows laptop, one old/secondhand phone |
| Time budget | 20+ hrs/week, ~3 months target |
| Repo visibility | **Public from Phase 1, MIT licence** | Decision locked in. README says "Phase 1 of 8 — expect rough edges". Never commit secrets. |

---

## Corrections to the original brief

The brief was good. These are the places where it was wrong, unrealistic, or missing something. Each one is resolved in this plan.

### 1. "Leave no trace" and "PWA install" contradict each other

A PWA needs a service worker and a cache to be installable. Both are traces on the PC. Also, the browser's own HTTP cache and history still record the visit.

**Resolution:** two separate modes.
- **Normal mode:** service worker registered, app shell cached, installable.
- **No-trace mode:** service worker is *not* registered, `Cache-Control: no-store` on every response, no `localStorage`/`sessionStorage`/`cookies`, object URLs revoked immediately, and the UI tells the user to use a private/incognito window. In no-trace mode the "Install app" button is hidden with the reason printed.
- Always set `Referrer-Policy: no-referrer` and never put the secret in the URL path or query string.

### 2. The secret in the URL fragment still lands in browser history

The fragment (`#...`) is not sent to the server — good — but Chrome/Firefox/Safari **do** store the full URL, fragment included, in history.

**Resolution:** as soon as the app reads the secret out of the fragment, it calls `history.replaceState()` to rewrite the URL to a fragment-free version. Session secret lives in a JS closure + `CryptoKey` object only. Plus short session lifetime limits the damage window. The threat model states this plainly: "the secret may survive in browser history until the user clears it; no web app can prevent that."

### 3. IP addresses are visible, no matter what

- The signaling server sees both public IPs (that is inherent to any rendezvous server).
- The TURN server sees both IPs (inherent to relaying).
- STUN exposes your **local** IP to the peer unless the browser uses mDNS candidates. Chrome and Firefox use mDNS (`.local`) candidates by default; **Safari does not**, so Safari peers see each other's real LAN IP.

**Resolution:** cannot be fixed, only disclosed. The threat model lists it under "cannot protect against" and the scrubber report tells the user that GPS is gone but "whoever receives this file learns your IP address."

### 4. "Real server-side expiry" cannot be hard in P2P mode

The server can kill the room and refuse new peers, but two peers that are already connected keep their data channel open unless their own apps honour the deadline. A hostile peer can ignore it.

**Resolution:** honest wording — "**server-enforced session lifetime**: the server closes the room at expiry and deletes the session record; peers also stop on their own timer. Against a modified client, expiry is best-effort in direct mode. **Hard TTL only exists in relay mode**, where bytes live on the server and the server deletes them." The UI uses this exact language.

### 5. SHA-256 streaming conflicts with "Web Crypto API only"

`crypto.subtle.digest()` is one-shot: to hash a 1 GB file you must load 1 GB into memory, which is exactly the "large files crash the tab" trap.

**Resolution:** use a **SHA-256 tree digest**:
- Every 16 KB chunk is hashed on its own with `crypto.subtle.digest('SHA-256', chunk)`.
- The final file digest is `SHA-256(concat(all chunk digests))`.
- The sender sends the final digest at the end of the transfer; the receiver recomputes and compares.

This is fully inside Web Crypto, needs no custom crypto, and is a real end-to-end integrity check. The UI calls it "SHA-256 tree digest" and the README explains that it is not the same number as `sha256sum file`, and why.

### 6. Password protection and "key in the URL" pull in opposite directions

If the key is in the URL, a password adds little. If the password *is* the key material, then anyone who captures one ciphertext plus the public salt can brute-force the password offline, with no server involved.

**Resolution:** layered design.
- The QR secret `S` gives **session access** and **signaling encryption** (server-blindness).
- The **file key** comes from the password if one is set (`PBKDF2-SHA256`, 600,000 iterations, random 16-byte salt), otherwise from `S`.
- The file key is separate from the access secret, so the server (which stores only `SHA-256(S)`) cannot derive it even if it wants to.
- Password strength is enforced hard (minimum 16 characters, or 4+ random words from a wordlist). Weak passwords are refused with a clear message, because PBKDF2 makes offline cracking cheap for short passwords.
- **SPAKE2 (a real PAKE) is deferred to Phase 6+** as an optional hardening for the password handshake. Planned, not promised.

### 7. Chunk nonce safety

**Resolution:** each chunk gets its own key, derived with HMAC-SHA256: `chunkKey_i = HMAC(fileKey, "easydrop/chunk/v1" || uint32(i))`, and a **fixed 12-byte zero nonce** with that chunk key. Different chunk = different key, so the nonce is never reused with the same key (Rule 4 satisfied twice over). The chunk index travels in the clear (4 bytes) so the receiver can detect reordering and gaps.

### 8. Scrubber gotchas that will silently corrupt files if missed

| Trap | Consequence if ignored |
|---|---|
| Canvas redraw drops EXIF **including orientation** | Photos come out sideways |
| Deleting `word/comments.xml` without touching the document body | Word reports the file as corrupt |
| Tracked changes live in `w:ins`/`w:del` inside `document.xml` | Redlines still visible in Word |
| `docProps/custom.xml` and thumbnail leak more than `core.xml` | Scrub is incomplete |
| `pdf-lib` clears the Info dictionary but the XMP `/Metadata` stream survives | Author still readable in Acrobat |
| HEIC via libheif is **LGPL** | Licence obligations on distribution |
| HEIC→JPEG drops HDR/gain-map data | Washed-out or flat-looking photos |

**Resolution:** all seven handled explicitly in the Phase 4 task list and in the scrubber's own "what was removed" report.

### 9. In-app QR scanning is the wrong default

Requesting camera access on the phone creates a permission prompt, a trace in the browser's permission history, and requires HTTPS anyway.

**Resolution:** the phone scans with its **native camera app**, which opens the URL directly. An in-app scanner is an optional Phase 7 extra, off by default.

### 10. CDN scripts are a hole in the whole idea

Any third-party script loaded at runtime can phone home.

**Resolution:** every dependency is bundled locally. Zero external requests at runtime. CSP with `default-src 'self'` and no external origins. The Phase 8 audit checks the built bundle for stray URLs.

### 11. Missing pieces the brief did not cover

Added to this plan: automated tests (unit + Playwright end-to-end with two browser contexts), server-restart recovery, TURN credentials that expire (coturn `use-auth-secret`, HMAC time-based creds), an abuse kill switch on the server, a third-party licence inventory file, a name/trademark availability check before release, `COOP`/`COEP` headers only on the routes that need them (ffmpeg multi-thread), and explicit handling of `node:sqlite` unavailability.

### 12. Hosting: Oracle Always Free, with honest caveats

Oracle's Always Free tier gives a permanent free VPS. **Caveats:** signup is frequently rejected for "capacity" errors, idle instances can be reclaimed, and the public IP changes on restart. Mitigation: DuckDNS dynamic hostname updated by a cron job, so the hostname is stable even when the IP moves.

---

## Architecture

```
┌──────────────┐                        ┌──────────────┐
│  Phone       │                        │  PC (lab)    │
│  React PWA   │                        │  React PWA   │
└──────┬───────┘                        └──────┬───────┘
       │  1. GET / (static app)                    │
       │  2. POST /api/sessions  {code, secretHash}│
       │  3. WS  /ws  (socket.io, payloads encrypted)│
       │                                           │
       │        ┌──────── VPS (Oracle Always Free) ────────┐
       │        │  Caddy :443  ── TLS, HSTS, CSP          │
       │        │      │                                    │
       │        │  Node/Express  ── static + REST + socket.io│
       │        │      │                                    │
       │        │  SQLite (easydrop.db)                    │
       │        │  coturn :3478/5349  (STUN/TURN)         │
       │        └──────────────────────────────────────────┘
       │                                                │
       └══════ 4. WebRTC data channel (AES-GCM) ════════┘
              direct, server never sees bytes
              (relayed via TURN only if direct path fails)
```

### Data flow of one file transfer

1. PC opens app → creates session → **client** generates `S` (32 random bytes) and `code`.
2. PC posts `{code, secretHash: SHA-256(S)}` → server stores it, returns `{code, salt, expiresAt}`.
3. PC renders a QR of `https://host/r#c=CODE&k=base64url(S)` — **generated client-side**, so `S` never leaves the PC.
4. Phone scans QR with native camera → opens URL → app reads fragment → replaces history entry immediately.
5. Phone posts `SHA-256(S)` as join proof → server compares → both join the socket.io room `session:CODE`.
6. Offer/answer/ICE candidates are exchanged **encrypted** under `signalKey = HMAC(S, "easydrop/signal/v1")`. The server relays opaque blobs. It cannot read or tamper with them without breaking decryption.
7. Both sides derive the **file key**: with password → `PBKDF2(password, salt, 600000)` then `HMAC(pk, "easydrop/file/v1")`; without → `HMAC(S, "easydrop/file/v1" || salt)`.
8. Three-word check = 3 words picked from `HMAC(fileKey, "easydrop/check/v1")`. Sender shows them on screen; the receiver types the password, derives the same key, sees the words, and both confirm out loud.
9. Receiver approves (or the sender approves the receiver — configurable). Until then, no data channel messages flow.
10. File is chunked at 16 KB. Each chunk → `chunkKey_i = HMAC(fileKey, "easydrop/chunk/v1" || i)`, AES-GCM with a fixed zero nonce, tag included. Message = `[4-byte index][ciphertext][16-byte tag]`.
11. Backpressure via `dc.bufferedAmount` and `bufferedAmountLowThreshold`.
12. Sender computes a SHA-256 tree digest over all chunk digests and sends it last. Receiver recomputes and compares.
13. On the PC, chunks are assembled into a `Blob` held in memory, shown as a preview, and written to disk **only** when the user clicks Save.

### Key derivation table

| Name | Derivation | Secret? | Who knows it |
|---|---|---|---|
| `S` — session secret | 32 random bytes, `crypto.getRandomValues` | Yes | Both peers (via QR fragment) |
| `secretHash` | `SHA-256(S)` | No (safe to hold server-side) | Server |
| `signalKey` | `HMAC-SHA256(S, "easydrop/signal/v1")` | Yes | Both peers |
| `salt` | 16 random bytes per session | No | Server + both peers |
| `fileKey` | password? `HMAC(PBKDF2(P,salt,600000), "easydrop/file/v1")` : `HMAC(S, "easydrop/file/v1"‖salt)` | Yes | Both peers (receiver only after typing password) |
| `chunkKey_i` | `HMAC-SHA256(fileKey, "easydrop/chunk/v1"‖uint32(i))` | Yes | Both peers |
| check words | `HMAC(fileKey, "easydrop/check/v1")` → 3 of 256 words | No (shown on screen) | Both peers |

**Rule 4 check (never reuse a nonce with the same key):** every chunk uses a distinct derived key, and each of those keys is used with exactly one fixed nonce. There is no path where one key sees two nonces.

---

## Threat model

### What EasyDrop protects against

| Threat | How |
|---|---|
| Login/session traces on the untrusted PC | No accounts, no cookies, no OAuth, no third-party scripts |
| Files left in the PC's Downloads folder or HTTP cache | Nothing written to disk until the user clicks Save; `no-store` headers; no-trace mode disables the service worker |
| Phone exposed via USB cable | No cable involved; no USB debugging, no file-system access |
| The server reading the file | File bytes are AES-GCM encrypted in the browser; the server holds only `SHA-256(S)` |
| The server reading the filename | The manifest is encrypted under `fileKey` before it is sent |
| The server tampering with the handshake | Signaling payloads are encrypted under `signalKey`; a MITM breaks decryption |
| A password guessable by the server or a network sniffer | Password never leaves the device; PBKDF2 600k + enforced strength |
| GPS / author / comments leaking via metadata | Scrubber runs before send and reports what it removed |
| A receiver silently keeping everything | Expiry, download limits (relay mode), the honest "direct mode cannot enforce a download limit" banner |
| A leftover file after a session | Panic wipe: keys zeroed, session revoked server-side, object URLs revoked, UI reset |

### What EasyDrop cannot protect against

| Threat | Honest answer |
|---|---|
| Keylogger or screen recorder on the PC | Nothing in software can stop this |
| A receiver screenshotting or re-saving the file | The bytes are already on their device |
| A compromised phone | Out of scope |
| A malicious browser extension | Out of scope, but the no-trace mode + CSP + zero third-party scripts shrinks the surface |
| A hostile network operator breaking TLS | The app refuses to run on a certificate error; a MITM with a trusted CA is out of scope |
| **Your IP address** | The server and TURN both see it. Safari peers also see each other's LAN IP |
| **Timing and volume metadata** | A passive observer can tell a file was sent and roughly how big. The server cannot see the name or the size (encrypted manifest) but traffic shape leaks |
| A modified client ignoring expiry | Direct-mode expiry is best-effort. Hard TTL exists only in relay mode |
| A password captured in ciphertext form | PBKDF2 makes weak passwords crackable offline. This is why the strength rule is enforced, not optional |
| Perfect scrubbing | Metadata lives in places no library can reach (embedded thumbnails, printer marks, paper scans). The report says what was removed; it never says "perfectly clean" |

---

## Database design

### Choice: SQLite through Node's built-in `node:sqlite`

**Why SQLite:** one file, zero server, zero ops. The data is tiny — a few hundred rows of session metadata at most. There is no write concurrency problem because there is one server process and writes are rare (create session, increment counter, delete expired). A beginner can read the whole schema in one file, dump it with `sqlite3 easydrop.db .dump`, and debug it without learning a client/server protocol. Node 26 (installed here) ships `node:sqlite` with no npm dependency and no native build step — important on Windows.

**When to upgrade:** if you ever need (a) more than one signaling server process sharing sessions, (b) high write throughput from many concurrent relay uploads, or (c) row-level locking across processes. At that point move to PostgreSQL. The migration is a schema-file change because all SQL is in one module (`server/src/db.ts`) and no ORM is used.

**No ORM.** Raw SQL in one file. A beginner can see exactly what runs. `node:sqlite` has a `prepare()`/`get()`/`all()`/`run()` API very close to `better-sqlite3`.

### Tables — two, and only two

```sql
-- 1. Sessions. Created by the PC, joined by the phone, deleted at expiry.
CREATE TABLE IF NOT EXISTS sessions (
  id            TEXT PRIMARY KEY,      -- random 16-byte hex, internal, never shown
  code          TEXT NOT NULL UNIQUE,  -- 6 chars, human-typed, shown to user
  secret_hash   TEXT NOT NULL,         -- SHA-256(S) hex. The ONLY secret-derived value the server holds.
  salt          BLOB NOT NULL,         -- 16 random bytes, public, used for PBKDF2
  created_at    INTEGER NOT NULL,      -- unix ms
  expires_at    INTEGER NOT NULL,      -- unix ms
  status        TEXT NOT NULL,         -- 'active' | 'revoked' | 'expired'
  mode          TEXT NOT NULL,         -- 'direct' | 'broadcast' | 'private'
  max_peers     INTEGER NOT NULL DEFAULT 2,
  revoked_at    INTEGER                -- set by panic wipe
);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

-- 2. Relay blobs (Phase 6). Ciphertext only. The server cannot decrypt these.
CREATE TABLE IF NOT EXISTS relay_objects (
  id             TEXT PRIMARY KEY,     -- random 16-byte hex
  session_id     TEXT NOT NULL REFERENCES sessions(id),
  storage_path   TEXT NOT NULL,        -- relative path under data/relay/
  byte_size      INTEGER NOT NULL,
  created_at     INTEGER NOT NULL,
  expires_at     INTEGER NOT NULL,
  downloads_used INTEGER NOT NULL DEFAULT 0,
  download_limit INTEGER NOT NULL DEFAULT 1,  -- 0 = unlimited
  deleted_at     INTEGER              -- set when consumed or swept
);
CREATE INDEX IF NOT EXISTS idx_relay_expires ON relay_objects(expires_at);
```

**What is deliberately NOT a table:**

| Thing | Why not a table |
|---|---|
| Peers / connected clients | Purely in-memory, lives in a `Map` in `server/src/rooms.ts`. Rebuilt on restart. Sessions last minutes; a restart means clients reconnect and re-join, which is correct behaviour, not data loss. |
| Download counter history | One integer column. An audit trail of who downloaded when is exactly the "trace" this project exists to avoid. |
| Rate-limit counters | In-memory `Map` of buckets, reset on restart. A restart resetting rate limits is acceptable; a restart resurrecting expired sessions is not. |
| Passwords, keys, file contents, filenames, hashes of file contents | **Never stored.** Rule 1 and the brief. |

### Data lifecycle

| Data | Lifetime | When removed |
|---|---|---|
| `sessions` row | 30 s / 5 min / 1 h from creation | Sweeper every 30 s deletes `expires_at < now` rows; also swept at startup. Panic wipe deletes immediately. |
| `relay_objects` row + file | TTL chosen at upload | Sweeper deletes row and unlinks file. Delete-after-download removes both at first successful download. |
| `data/relay/*` files | Same as row | Sweeper unlinks any file under `data/relay/` with no matching row (orphan sweep) — this is the "orphaned files after DB deletion" trap, handled by the *file* being authoritative-first: unlink file, then delete row. If the process dies between, the startup sweep finds the orphan file and removes it. |
| Peer state in memory | Session lifetime | Dropped when the room closes. |
| Everything on the PC | Until the user clicks Save | Nothing is written before then. |
| Browser storage in no-trace mode | None | Never created. `localStorage.clear()` + `history.replaceState` on panic. |

**Cleanup sweeper** (`server/src/cleanup.ts`): runs every 30 s and once at startup. Order matters: delete relay files first, then their rows, then expired sessions. Rows whose file is missing are removed too (self-healing).

---

## Filesystem design

```
easydrop/
├── plan/
│   └── plan.md                     ← this file
├── docs/
│   ├── THREAT_MODEL.md             ← the full model, mirrors the in-app text
│   ├── SELF_HOSTING.md             ← Oracle setup, DNS, coturn, Caddy, hardening
│   ├── DB_SCHEMA.md                ← schema, lifecycle table, SQL examples
│   ├── LICENSES.md                 ← every dependency + licence + obligations
│   └── ROADMAP.md                  ← phase status, tags, demo notes
├── server/                         ← Node + TS backend
│   ├── src/
│   │   ├── index.ts                ← entry: config, express, socket.io, sweeper
│   │   ├── config.ts               ← env parsing, one place for all settings
│   │   ├── db.ts                   ← ALL SQL lives here (the only schema file)
│   │   ├── sessions.ts             ← create/join/expire/revoke session logic
│   │   ├── rooms.ts                ← in-memory peer registry, broadcast, kick
│   │   ├── signaling.ts            ← socket.io events, encrypted relay of SDP/ICE
│   │   ├── relay.ts                ← Phase 6: encrypted blob upload/download
│   │   ├── cleanup.ts              ← TTL sweeper + orphan file sweep
│   │   └── ratelimit.ts            ← in-memory per-IP buckets
│   ├── tests/                      ← vitest, node environment
│   ├── tsconfig.json
│   └── package.json
├── web/                            ← React + TS PWA (same app for phone and PC)
│   ├── src/
│   │   ├── main.tsx
│   │   ├── App.tsx                 ← section order: intro, how, portal, threats, features
│   │   ├── lib/
│   │   │   ├── crypto.ts           ← ALL Web Crypto: PBKDF2, HMAC, AES-GCM, digests
│   │   │   ├── session.ts          ← create/join, key derivation, fragment handling
│   │   │   ├── webrtc.ts           ← peer connection, data channel, ICE, backpressure
│   │   │   ├── transfer.ts         ← chunking, progress, digest, reassembly
│   │   │   ├── manifest.ts         ← encrypted file manifest format
│   │   │   └── scrub/              ← metadata scrubber
│   │   │       ├── index.ts        ← dispatcher + report builder
│   │   │       ├── image.ts        ← canvas redraw, EXIF orientation handling
│   │   │       ├── heic.ts         ← HEIC → JPEG
│   │   │       ├── pdf.ts          ← pdf-lib metadata clearing
│   │   │       ├── docx.ts         ← JSZip comment/tracked-change stripping
│   │   │       └── report.ts       ← what was found / removed
│   │   ├── components/
│   │   │   ├── SendTab.tsx
│   │   │   ├── ReceiveTab.tsx
│   │   │   ├── SessionView.tsx     ← QR, code, countdown, three words, log, panic
│   │   │   ├── ScrubOptions.tsx
│   │   │   ├── ProgressBar.tsx
│   │   │   └── ThreatSection.tsx
│   │   ├── pages/                  ← routed views
│   │   └── styles/
│   ├── public/
│   │   ├── manifest.webmanifest
│   │   └── icons/
│   ├── vite.config.ts
│   └── package.json
├── shared/                         ← types shared by both sides, no runtime code
│   ├── protocol.ts                 ← message names, payload types, error codes
│   └── constants.ts                ← CHUNK_SIZE, LIMITS, WORDLIST ref
├── infra/
│   ├── docker-compose.yml          ← app + coturn, one file
│   ├── Dockerfile
│   ├── coturn/turnserver.conf
│   ├── Caddyfile
│   ├── duckdns-update.sh
│   └── systemd/                    ← optional unit files
├── scripts/
│   ├── dev.sh                      ← run server + web dev together
│   └── smoke-test.sh
├── .github/workflows/ci.yml        ← lint + test on push
├── LICENSE                         ← MIT
├── README.md
└── package.json                    ← npm workspaces root
```

**Why this shape:** three top-level code areas that never import each other except through `shared/`. `web/` never imports from `server/`. `server/` never imports from `web/`. The `shared/` folder is types only, so there is no runtime coupling and no build-order headache. `infra/` holds everything deployment-specific so deleting it does not touch the app. `docs/` holds the things a reviewer reads.

**Monorepo shape:** npm workspaces at the root with `web` and `server` as the two workspaces. One `node_modules` at the root, one `npm install`, one `npm test` that runs both suites.

---

## Tech stack and why

| Choice | Why this and not the alternative |
|---|---|
| **React + TypeScript + Vite** | The transfer UI has real state (progress, backpressure, approval, peer list, panic). React's state model handles that without manual DOM juggling. Vite gives instant HMR and a tiny prod build. TypeScript catches the exact class of bug this project is full of — mismatched message shapes between phone and PC. |
| **Node.js + TypeScript + Express** | One language across the whole stack means shared types in `shared/` work with no build glue. Express is the most-documented server framework there is. |
| **socket.io** for signaling | Rooms, automatic reconnection, heartbeat, and a fallback transport are built in. Raw `ws` means writing all of that yourself — more code, more bugs, and this is not where the interesting work is. |
| **SQLite via `node:sqlite`** | Zero setup, single file, no server to run, no native build (important on Windows). Enough for the actual data volume by a wide margin. |
| **Web Crypto API only** | Required by the brief, and genuinely the right call — no custom crypto means no custom crypto bugs. The one cost (no streaming digest) is handled with a tree digest. |
| **PBKDF2 via `crypto.subtle.deriveBits`** | Built in, no WASM, no licence questions. 600,000 iterations of SHA-256 is the current OWASP guidance. |
| **pdf-lib** | MIT, pure JS, works in the browser, no native deps. The only mature in-browser PDF writer. |
| **JSZip** | MIT, pure JS, the standard for reading OOXML (DOCX is a zip of XML). |
| **coturn** | The reference TURN server, GPL-2.0 but it runs as a **separate process** — you do not link or redistribute it, you just run it. That is an "mere aggregation" situation, not distribution. Documented in `docs/LICENSES.md`. |
| **Caddy** | Automatic HTTPS with zero config, ACME renewals included, one binary. Nginx + certbot is more steps for no benefit. |
| **Vitest + Playwright** | Vitest matches Vite's config so there is one config file, not two. Playwright gives real two-context browser tests, which is the only way to test WebRTC properly. |
| **Docker Compose** | One file describes app + coturn. A beginner can read the whole deployment in one screen. |

### Third-party dependencies (exact list, all licences checked)

| Package | Licence | Where | Note |
|---|---|---|---|
| `react`, `react-dom` | MIT | web | |
| `socket.io`, `socket.io-client` | MIT | server, web | |
| `express` | MIT | server | |
| `pdf-lib` | MIT | web | |
| `jszip` | MIT | web | |
| `heic2any` | MIT (bundles libheif, LGPL-2.1) | web | **LGPL obligations**: ship the libheif source offer + notice. Listed in LICENSES.md. Fallback: native Safari decode. |
| `qrcode` | MIT | web | client-side generation only, so the secret never reaches the server |
| `zxcvbn` | MIT | web | password strength meter |
| `hash-wasm` | MIT | web | optional Argon2id, loaded only if PBKDF2 proves too slow on an old phone |
| `vitest` | MIT | both | |
| `@playwright/test` | Apache-2.0 | root | |
| `typescript`, `vite` | MIT / MIT | both | |
| `ffmpeg.wasm` + `@ffmpeg/core` | MIT wrapper, **LGPL-2.1 ffmpeg build** | web | **Phase 7 only, optional, lazy-loaded.** Must use the non-GPL build. `core-mt` needs SharedArrayBuffer → needs COOP/COEP on that route only. |

**Explicitly avoided:** anything GPL/AGPL that would infect the MIT project (ffmpeg GPL builds, `ffmpeg-static` GPL binaries, `pdfkit` with GPL fonts), anything that phones home, anything not vendored locally.

---

## Phases

Each phase ends with a **working, testable prototype** that gets committed and tagged. Tag format: `v0.1.0-phase1`, `v0.2.0-phase2`, …

---

### Phase 1 — Handshake (two tabs, one machine)

**Goal:** prove the core idea works: two browser tabs exchange a file over a WebRTC data channel, with chunking, backpressure, a progress bar, and an integrity check.

**Why first:** if this does not work, nothing else matters. Everything later bolts onto this.

**Tasks**

Each task is a self-contained brief. It names the files, the test that proves it, and the command that proves it. Steps are written in RED-GREEN order: the test is written and watched fail before the code exists.

#### Task 1: Scaffold the monorepo

Files: root `package.json` (npm workspaces), `shared/`, `server/`, `web/`, `tsconfig.base.json`, `.gitignore`, `LICENSE` (MIT), `README.md`, `.env.example`.

Steps:
1. Root `package.json`: `private: true`, `license: MIT`, workspaces `["shared", "server", "web"]`, scripts `build`, `typecheck`, `test`, `test:e2e`, `dev:*`.
2. `tsconfig.base.json`: `strict`, `target ES2022`, `module ESNext`, `moduleResolution Bundler`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`.
3. `shared/package.json` = `@easydrop/shared`, `main`/`types` → `src/index.ts`, `exports` → `./src/index.ts`. It is TypeScript source, compiled by Vite/Vitest/tsc through the workspace symlink — no separate build step.
4. `server/package.json` = `@easydrop/server`: `express`, `socket.io`; dev: `tsx`, `typescript`, `vitest`, `@types/node`, `@types/express`.
5. `web/package.json` = `@easydrop/web`: `react`, `react-dom`, `socket.io-client`; dev: `vite`, `@vitejs/plugin-react`, `typescript`, `vitest`, `jsdom`, `@types/react`, `@types/react-dom`.
6. `.gitignore`: `node_modules/`, `dist/`, `.env`, `.env.*` (but not `.env.example`), `data/`, `.superpowers/`, `*.log`, `test-results/`, `playwright-report/`.
7. `LICENSE` = MIT, `README.md` saying "Phase 1 of 8 — WIP, two tabs on one machine can already move a file. Expect rough edges and no phone support yet." `docs/ROADMAP.md` with the phase table.
8. `.env.example` with dummy values only.
9. `npm install` at the root. `npm run typecheck` passes on the empty scaffold.

Commit: `chore: scaffold EasyDrop monorepo (shared/server/web)`.

#### Task 2: Shared protocol and constants

Files: `shared/src/constants.ts`, `shared/src/protocol.ts`, `shared/src/index.ts`, `shared/tests/protocol.test.ts`.

Steps:
1. RED: `shared/tests/protocol.test.ts` asserts `CHUNK_SIZE === 16384`, the session-code alphabet has 32 characters and excludes `I O 0 1`, `encodeChunkFrame`/`decodeChunkFrame` round-trip index + bytes, and `decodeChunkFrame` rejects a frame shorter than 4 bytes.
2. GREEN: `constants.ts` (values from Appendix B), `protocol.ts` (the `Envelope` and `WireMessage` types from Appendix A, plus `encodeChunkFrame`/`decodeChunkFrame`).

Commit: `feat(shared): protocol types, constants and chunk framing`.

#### Task 3: Server — Express app, health check, static serving, socket.io

Files: `server/src/config.ts`, `server/src/index.ts`, `server/src/app.ts`, `server/tests/app.test.ts`.

Steps:
1. RED: `server/tests/app.test.ts` — `GET /healthz` → `200 {ok:true}`; an unknown route → `404`.
2. GREEN: `config.ts` reads `PORT`, `HOST`, `WEB_DIST` from the environment with defaults (`3000`, `0.0.0.0`, `../../web/dist`). `app.ts` exports `createApp()`; `index.ts` starts it and attaches socket.io on path `/ws`.

Commit: `feat(server): express app, healthz endpoint and socket.io wiring`.

#### Task 4: Server — in-memory room registry

Files: `server/src/rooms.ts`, `server/tests/rooms.test.ts`.

Steps:
1. RED: `rooms.test.ts` — join adds the socket, `size(code)` grows, `broadcast(code, payload)` reaches every socket in the room but not sockets in another room, `broadcast(code, payload, exceptId)` skips one socket, `leave(code, socket)` removes it and deletes the room when it becomes empty.
2. GREEN: `rooms.ts` exports a `RoomRegistry` class over `Map<string, Set<Socket>>` with `join`, `leave`, `broadcast`, `size`, `codes`.

Commit: `feat(server): in-memory room registry`.

#### Task 5: Server — signaling events

Files: `server/src/signaling.ts`, `server/src/sessions.ts` (in-memory only in Phase 1), `server/tests/signaling.test.ts`.

Steps:
1. RED: `signaling.test.ts` starts the real server and drives it with two socket.io clients:
   - `session:create` → the server answers with a 6-character code from the unambiguous alphabet.
   - the second client joins with that code → the first client receives `peer:joined` with the second client's socket id.
   - the second client emits `signal:offer` addressed to the first → the first receives exactly that payload and nobody else does.
   - `session:join` with an unknown code → the server answers with an error.
2. GREEN: `sessions.ts` generates a random 6-character code with `crypto.randomInt` (never `Math.random`) and keeps sessions in memory with an expiry timestamp. `signaling.ts` registers the socket.io handlers and relays `signal:*` payloads to the addressed socket only.

Commit: `feat(server): signaling events and session codes`.

#### Task 6: Web — SHA-256 helpers and the tree digest

Files: `web/src/lib/crypto.ts`, `web/tests/crypto.test.ts`.

Steps:
1. RED: `crypto.test.ts` — `sha256Hex` of the empty input equals `e3b0c442...b855`; of `"abc"` equals `ba7816bf...f200`; `treeDigest([])` equals the SHA-256 of zero bytes (the 0-byte file case); `treeDigest` of one chunk digest equals the SHA-256 of that digest; two different chunk lists give two different tree digests.
2. GREEN: `crypto.ts` uses `crypto.subtle.digest` only. No custom crypto, no `Math.random`.

Commit: `feat(web): sha256 hex helper and sha-256 tree digest`.

#### Task 7: Web — WebRTC peer helper

Files: `web/src/lib/webrtc.ts`, `web/tests/webrtc.test.ts`.

Steps:
1. RED: `webrtc.test.ts` with a stub `RTCPeerConnection`:
   - ICE candidates that arrive **before** the remote description are queued and flushed once the remote description is set (the plan's most common WebRTC bug).
   - the creator role produces an offer and the joiner role produces an answer.
2. GREEN: `webrtc.ts` exports `createPeerConnection`, `createOffer`, `acceptOffer`, `addIceCandidate`, `createDataChannel`, and a `Peer` class that owns the peer connection, the data channel, the candidate queue and the role.

Commit: `feat(web): WebRTC peer helper with ICE candidate queueing`.

#### Task 8: Web — transfer engine (chunking, backpressure, reassembly)

Files: `web/src/lib/transfer.ts`, `web/tests/transfer.test.ts`.

Steps:
1. RED: `transfer.test.ts`:
   - `chunkFile` splits a byte array into 16 KB chunks and the concatenation equals the original.
   - `sendWithBackpressure` never lets `bufferedAmount` exceed the high-water mark (a fake data channel that accepts bytes) and resolves when every chunk was sent.
   - `receiveChunks` reassembles the received bytes into one blob, in order, and reports progress that reaches 100 % exactly once.
   - a chunk received out of order is detected (index gap reported).
2. GREEN: `transfer.ts` implements chunking, `bufferedAmount` backpressure using `bufferedAmountLowThreshold` + the `bufferedamountlow` event, and reassembly.

Commit: `feat(web): chunked transfer engine with backpressure`.

#### Task 9: Web — the two-tab UI

Files: `web/src/main.tsx`, `web/src/App.tsx`, `web/src/styles/app.css`, `web/src/lib/signal.ts`, `web/src/lib/client.ts`, `web/src/components/{SendTab,ReceiveTab,SessionView,ProgressBar,ThreatSection,LogView}.tsx`.

Steps:
1. `signal.ts` wraps socket.io: `createSession()`, `joinSession(code)`, `sendSignal(to, payload)`, `onSignal(handler)`.
2. `client.ts` owns the socket, the peer, and the transfer, and exposes a small event interface the UI subscribes to.
3. `App.tsx` renders the final section order: intro, how it works, portal (Send / Receive tabs), what it protects and what it can't, feature list.
4. Send tab: file picker → create session → session code, live log, peer list → send → progress bar → digest result.
5. Receive tab: code entry → join → peer connected → receive → progress bar → digest result → a "Save received file" link.
6. Dark, minimal, one accent colour, monospace for codes and digests.
7. `npm run build` produces `web/dist` with no external URLs in the bundle.

Commit: `feat(web): two-tab send/receive UI with progress and live log`.

#### Task 10: Playwright end-to-end test (two browser contexts)

Files: `playwright.config.ts`, `e2e/transfer.spec.ts`, `scripts/dev.sh`.

Steps:
1. `playwright.config.ts` — `webServer` builds the web app and starts the server on port 3100, `baseURL: http://127.0.0.1:3100`.
2. RED: `e2e/transfer.spec.ts` opens two browser contexts, creates a session in the first, joins with the code in the second, sends a generated 256 KB file, and asserts the progress bar reaches 100 %, the digests match, and the received bytes are byte-identical to the sent bytes.
3. GREEN: fix whatever the test exposes until it passes.
4. `npm run test:e2e` passes.

Commit: `test(e2e): playwright two-context transfer test`.

#### Task 11: CI, docs and the public release of Phase 1

Files: `.github/workflows/ci.yml`, `README.md`, `docs/ROADMAP.md`, `docs/THREAT_MODEL.md`.

Steps:
1. `.github/workflows/ci.yml`: checkout → `npm ci` → `npm run typecheck` → `npm test` → `npm run test:e2e` (Playwright with the Chromium browser installed) → `npm audit --audit-level=high`.
2. `README.md`: what it is, honest Phase-1 status, how to run it, the threat model summary, licence.
3. `docs/THREAT_MODEL.md`: the protected / not-protected tables from the plan.
4. `docs/ROADMAP.md`: Phase 1 done, Phase 2 next.
5. Manual checklist from this phase is run and ticked.
6. Tag `v0.1.0-phase1`.

Commit: `ci: GitHub Actions workflow, docs and phase-1 release`.

**Risks and traps**

- **Perfect negotiation is hard.** Use a fixed, asymmetric role: the session creator is always the **offerer** and the joiner always the answerer. Do not implement glare handling. One role, no race.
- **ICE candidates arrive before `setRemoteDescription`.** Queue candidates in an array and flush after the remote description is set. This is the single most common WebRTC bug.
- **`bufferedAmount` grows silently.** Without backpressure the tab freezes and the transfer "hangs". Log the value in the Phase 1 live log so you can see it working.
- **A 0-byte file.** Handle it explicitly; the tree digest of zero chunks must be defined (SHA-256 of empty string) and both sides must agree.
- **Chrome's "multiple tabs" throttle.** Background tabs get throttled timers. Phase 1 tests use two tabs in the same window or two separate windows, and the test asserts on events, not timers.

**Manual test checklist**

- [ ] Two tabs in the same browser can join the same 6-character code.
- [ ] A 1 MB text file transfers with a visible, monotonic progress bar.
- [ ] Progress reaches 100 % exactly once and the file completes.
- [ ] The received file's bytes match the original byte-for-byte (compare SHA-256 of the file on disk via `sha256sum` / PowerShell `Get-FileHash`).
- [ ] The tree digest shown on both sides matches.
- [ ] A 100 MB file transfers without the tab becoming unresponsive; `bufferedAmount` stays bounded (watch it in the log).
- [ ] Closing the sending tab mid-transfer stops the transfer cleanly and shows an error, not a hang.
- [ ] The WebRTC stats panel shows the selected candidate pair (host / srflx / relay).

**Done when:** a file moves between two tabs, the progress bar works, the digest matches, `npm test` is green in CI, and the repo has a `v0.1.0-phase1` tag.

**What Phase 1 changed in this plan** (each of these was wrong or ambiguous when the phase was
written, and the plan was corrected while building it):

| Plan said | Now | Why |
|---|---|---|
| Backpressure: `bufferedAmountLowThreshold` default 1 MB, high-water mark 256 KB | The threshold sits **below** the pause point: 240 KB (the 256 KB high water mark minus one 16 KB chunk) | `bufferedamountlow` fires only when the buffer *decreases past* the threshold. With the threshold at or above the pause point, the buffer can already be below it when the sender starts waiting, there is no downward crossing left to report, and the event never arrives — the transfer hangs forever with no error and no progress. Using one number for both is the same bug in a different shape |
| The client posts the session code, the server stores it | The server generates the code with `crypto.randomInt` and the client only shows it | The server owns the session list, so it can guarantee the code is unique. The SQLite table arrives in Phase 2; nothing else changes |
| Signaling events `session:create`, `session:join` answer with events | They answer with a socket.io acknowledgement | Two events of the same name cannot be matched up to the request that caused them. The first version of the test read one code twice because of exactly this |
| "the tree digest of zero chunks must be defined" | Defined as SHA-256 of zero bytes, and tested | A 0-byte file is a real case, not a corner nobody hits |
| "Closing the sending tab mid-transfer shows an error, not a hang" | The receiver aborts when the data channel closes or the peer leaves, and gives up after 30 s of silence | The channel close event is immediate; the stall timer is the backstop for a network that goes quiet without closing |
| Nothing said about the *sender* when the other side disappears | The sender also wakes up on the channel's `close` event and fails with an error | A sender blocked on a full send buffer waits for `bufferedamountlow`, which never arrives on a dead channel. The sender hung instead of failing |
| A socket belongs to one session | A socket leaves its old room before it joins a new one | Creating a second session left the socket in the first room, where it kept hearing about unrelated peers, and that room was never cleaned up |

---

### Phase 2 — Phone to PC

**Goal:** the real scenario works over the internet between two different devices on different networks.

**Tasks**

Each task is a self-contained brief, in the same shape as Phase 1: it names the files, the
test that proves it, and the commit that lands it. Steps are written in RED-GREEN order —
the test is written and watched fail before the code exists.

Phase 2 has two kinds of task. **Code tasks** have an automated test and a RED-GREEN
step. **Setup tasks** have no unit test — they change a machine, not a file — so their
"test" is a named manual check, written in the same place the test would be.

#### Task 1: The VPS, hardened

Files: `infra/duckdns-update.sh`, `infra/systemd/keepalive.service`, `infra/systemd/keepalive.timer`, `infra/README.md`.

Steps:
1. Create the Oracle Always Free VM: Ubuntu 24.04, 1 GB RAM (AMD) or 4 ARM cores, a boot
   volume of at least 50 GB. If signup fails with "capacity", retry a few times and then
   use the fallback: Hetzner CX22, pay for one month only.
2. Create a non-root user with `sudo`. Copy your SSH public key in. **Disable password
   login** in `/etc/ssh/sshd_config` (`PasswordAuthentication no`) and check the change
   before you close the old session.
3. `ufw` allows only 22, 80, 443, 3478, 5349 and 49160-49200 (the TURN relay range).
   `ufw default deny incoming`.
4. `unattended-upgrades` on, `fail2ban` running with `sshd` enabled.
5. `infra/duckdns-update.sh` updates the DuckDNS hostname to the box's current IP, and a
   cron job runs it every 5 minutes. The hostname has to survive an IP change, so this
   cannot be a one-off.
6. A systemd timer pings `/healthz` every 5 minutes so Oracle does not reclaim the idle
   instance, and restarts the app if it is down.
7. **Manual check:** log in as the non-root user with the key only; password login is
   refused; `sudo ufw status` lists exactly the ports above; `systemctl is-active
   fail2ban` says active; the DuckDNS hostname resolves to the box's public IP.

Commit: `infra: oracle vps hardening, duckdns updater and keepalive timer`.

#### Task 2: Caddy in front of the app

Files: `infra/Caddyfile`.

Steps:
1. Install Caddy. `infra/Caddyfile` proxies `easydrop.example.duckdns.org` to
   `localhost:3000`, with automatic HTTPS from Let's Encrypt.
2. Add the headers from Phase 3 now, because they are cheap now and annoying to add later:
   `Strict-Transport-Security`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options`,
   `X-Frame-Options: DENY`, `Permissions-Policy`, and a `Content-Security-Policy` of
   `default-src 'self'`.
3. `http://` on the hostname redirects to `https://`.
4. **Manual check:** `curl -I https://host` answers 200 and shows every header above;
   `curl -I http://host` answers 301 to the `https://` URL.

Commit: `infra: caddy reverse proxy with tls and the security headers`.

#### Task 3: coturn, the relay

Files: `infra/coturn/turnserver.conf`.

Steps:
1. Install coturn. `turnserver.conf` uses `use-auth-secret` with the shared secret read
   from an env file that is **never committed** — `.env.example` gets a dummy value.
2. `realm` is the hostname. `cert` and `pkey` point at Caddy's certificate files.
3. `no-multicast-peers`, and `--denied-peer-ip` for the private ranges, so a plain
   internet client cannot use TURN to reach a machine on someone's LAN.
4. `min-port 49160`, `max-port 49200` — the same range `ufw` opens.
5. **Manual check:** `turnutils_uclient` connects with a generated credential and relays
   traffic; in the browser's stats panel a `relay` candidate pair shows up.

Commit: `infra: coturn with time-based credentials and denied private ranges`.

#### Task 4: The SQLite session store

Files: `server/src/db.ts`, `server/tests/db.test.ts`.

Steps:
1. RED: `db.test.ts` opens a database in a temp folder, creates the `sessions` table from
   the schema in this file, inserts a session, reads it back by code, and sweeps a row
   whose `expires_at` has passed. The test also asserts that a `secret_hash` can be read
   but that no column holds the secret itself.
2. GREEN: `db.ts` uses `DatabaseSync` from `node:sqlite` — no npm dependency, no native
   build. All SQL lives in this one file. No ORM: raw SQL, so a beginner can read the
   whole schema in one screen.
3. The two tables from the database design section, exactly as written there:
   `sessions` and `relay_objects` (the second one stays empty until Phase 6).
4. The sweeper runs at startup and every 30 seconds: delete rows whose `expires_at` has
   passed, set their `status` to `expired`, and delete them.
5. **Manual check:** none needed — this task is covered by its test.

Commit: `feat(server): sqlite session store with the schema in one file`.

#### Task 5: Session create and join over HTTP

Files: `server/src/app.ts`, `server/src/sessions.ts`, `server/tests/sessions-api.test.ts`.

Steps:
1. RED: `sessions-api.test.ts` — `POST /api/sessions` answers 201 with a 6-character code
   from the unambiguous alphabet and an expiry; `POST /api/sessions/:code/join` answers
   200 for a known code, 404 for an unknown one, and 410 for an expired one; both hit the
   SQLite file, not memory.
2. GREEN: the routes are added to `app.ts`. `sessions.ts` is rewritten on top of `db.ts`.
   The old socket.io `session:create` and `session:join` events are **removed** — the
   session is a REST thing now, and socket.io is left with signalling only. The existing
   server tests and the Playwright tests are updated in the same commit.
3. The session code is generated with `crypto.randomInt` on the server, never
   `Math.random`, so the code is unique. The internal primary key is 16 random bytes as
   hex. The `salt` is 16 random bytes and the server hands it out — it is public and
   exists for PBKDF2 in Phase 3.
4. `mode` is `direct` and `max_peers` is 2 for now. The columns exist so the schema does
   not have to change in Phase 5, but the UI only offers direct mode.
5. **Manual check:** none needed — this task is covered by its test.

Commit: `feat(server): session create and join over http, backed by sqlite`.

#### Task 6: The browser makes the secret and proves it

Files: `shared/src/protocol.ts`, `web/src/lib/session.ts`, `web/src/lib/crypto.ts`,
`server/src/sessions.ts`, `web/tests/session.test.ts`.

Steps:
1. RED: `session.test.ts` — the browser can make a 32-byte secret with
   `crypto.getRandomValues` and derive `SHA-256(S)`; the server refuses a join whose hash
   does not match the stored one (`403`, `BAD_PROOF`); the server never stores `S` itself,
   only its hash.
2. GREEN: the browser generates the secret and sends only the hash. The server compares
   the hash with `crypto.timingSafeEqual` and refuses a mismatch. The secret never travels
   to the server — it travels in the QR fragment, phone to phone.
3. The join request is the proof of possession: you cannot join a session without the
   secret, so a session code alone is not enough to take over somebody's session.
4. `web/src/lib/crypto.ts` grows `randomBytes` and `sha256Hex` helpers. `Math.random` is
   never used anywhere in the project.
5. **Manual check:** none needed — this task is covered by its test.

Commit: `feat(web): the browser makes the session secret and proves it`.

#### Task 7: Runtime config from the server

Files: `server/src/config.ts`, `server/src/app.ts`, `web/src/lib/config.ts`,
`server/tests/config-api.test.ts`.

Steps:
1. RED: `config-api.test.ts` — `GET /api/config` answers 200 with the ICE servers, the
   chunk size and the limits; it contains no TURN credential and no shared secret.
2. GREEN: the server reads its own config from the environment and serves the parts the
   browser needs. `web/src/lib/config.ts` fetches it at startup and the app waits for it
   before it creates a peer connection. Nothing is hardcoded in the client bundle.
3. The app still works when `/api/config` fails: fall back to host candidates only, and
   say so in the live log.
4. **Manual check:** `curl https://host/api/config` shows the JSON and no secrets.

Commit: `feat(web): fetch the runtime config from the server`.

#### Task 8: Short-lived TURN credentials

Files: `server/src/turn.ts`, `server/src/app.ts`, `server/tests/turn.test.ts`.

Steps:
1. RED: `turn.test.ts` — the credential endpoint answers with a username of the form
   `expiry:client` and a password that is `base64(HMAC-SHA1(secret, username))`, checked
   against a known-answer vector; the shared secret is not in the response; a credential
   for a time in the past is refused.
2. GREEN: the server computes the credential with the shared secret from the environment.
   The secret never leaves the server, and the client only ever holds a credential that
   expires.
3. `GET /api/turn-credentials` returns the username, the password and the expiry in
   seconds. The client asks for it when it needs a relay, not at startup.
4. **Manual check:** none needed — this task is covered by its test.

Commit: `feat(server): short-lived turn credentials from a shared secret`.

#### Task 9: The QR code, made in the browser

Files: `web/src/lib/qr.ts`, `web/tests/qr.test.ts`, `web/package.json`.

Steps:
1. RED: `qr.test.ts` — the QR payload is exactly `https://host/r#c=CODE&k=base64url(S)`;
   the secret is in the **fragment**, never in the path or the query string; and no
   network call is made to make the code.
2. GREEN: the `qrcode` package (MIT) renders the code in the browser. The payload is
   built from the hostname, the session code and the base64url secret.
3. The library is bundled locally. No CDN, no external request, no third-party script —
   the whole point of the project.
4. **Manual check:** none needed — this task is covered by its test.

Commit: `feat(web): client-side qr code for the session url`.

#### Task 10: Read the fragment and wipe it from the address bar

Files: `web/src/lib/session.ts`, `web/tests/session.test.ts`.

Steps:
1. RED: `session.test.ts` — parsing `c=CODE&k=SECRET` gives the code and the secret;
   a fragment with a missing or malformed part is refused; the base64url decoder rejects
   a bad character.
2. GREEN: the app reads the fragment on load, and calls `history.replaceState()` right
   away to rewrite the URL to one without the fragment. The secret lives in a JS closure
   and nothing else.
3. **This cannot be fully automated.** The browser history is not reachable from a test.
   The e2e test checks that the address bar no longer has the fragment after joining;
   the rest is on the reader of the code.
4. The threat model says this plainly: the secret can still survive in browser history
   until the user clears it. No web app can do better.
5. **Manual check:** open the QR link on the phone, join, and look at the address bar —
   the fragment is gone.

Commit: `feat(web): read the session fragment and strip it from the url`.

#### Task 11: The session screen — QR, code, countdown, panic placeholder

Files: `web/src/components/SessionView.tsx`, `web/src/components/Countdown.tsx`,
`web/src/lib/countdown.ts`, `web/tests/countdown.test.ts`, `e2e/transfer.spec.ts`.

Steps:
1. RED: `countdown.test.ts` — the countdown counts down from the expiry and reaches zero
   on time; at zero the client refuses to start a transfer.
2. GREEN: `SessionView` shows the QR code, the big session code, the countdown and the
   live log. The countdown is driven by the server's `expiresAt`, not by a local guess.
3. The panic button is a **placeholder** in this phase: it is rendered, it says plainly
   that it does nothing yet, and the real wipe arrives in Phase 3. An unfinished button
   that pretends to work is worse than no button.
4. The e2e test asserts the QR is on the screen and that the countdown counts down.
5. **Manual check:** the QR scans with the phone's **native camera app** and opens the
   session. No in-app camera, no permission prompt.

Commit: `feat(web): qr code, session code, countdown and a panic placeholder`.

#### Task 12: Preview the file in memory, then save it

Files: `web/src/lib/preview.ts`, `web/src/components/ReceiveTab.tsx`,
`web/tests/preview.test.ts`, `e2e/transfer.spec.ts`.

Steps:
1. RED: `preview.test.ts` — an image is detected as an image, text as text, anything else
   as generic; the preview never writes anything; the file name and size are shown.
2. GREEN: the receiver shows a preview from the bytes in memory: an image preview, a text
   preview, and a metadata row for anything else. Then a **Save** button.
3. Nothing is written to disk before the Save click. The blob URL is revoked when it is
   replaced, and on unmount.
4. The e2e test asserts the file is not on disk before Save and is byte-identical after.
5. **Manual check:** `ls` in the Downloads folder shows nothing until Save is clicked.

Commit: `feat(web): preview the received file in memory with a save button`.

#### Task 13: Two ways to save on a phone

Files: `web/src/components/ReceiveTab.tsx`, `web/src/lib/save.ts`, `web/tests/save.test.ts`.

Steps:
1. RED: `save.test.ts` — the save path is picked by what the browser supports:
   `showSaveFilePicker` when it exists, `navigator.share` when it exists, and a Blob URL
   opened in a new tab as the last resort. The right one is chosen for the browser in
   front of it, and nothing ever auto-opens.
2. GREEN: the Save button uses the picked path. On iOS, `navigator.share` with the file
   is the only path that works; a Blob URL opened in a new tab is the manual fallback for
   "Save to Files".
3. A file that Safari cannot save with `<a download>` still gets to the user.
4. **This cannot be tested on this machine.** It needs a real iPhone. The unit test proves
   the choice is right; the phone proves it works.
5. **Manual check:** on the iPhone, the file appears in Files after Save, with the right
   name.

Commit: `feat(web): save paths that work on a phone`.

#### Task 14: The layout on a small screen

Files: `web/src/styles/app.css`, `web/index.html`.

Steps:
1. The viewport meta tag is right for a phone, the tap targets are big enough, and the
   session code and QR code fit on a narrow screen.
2. The Send and Receive tabs are usable with a thumb, and nothing scrolls sideways.
3. **Manual check:** open the app on the phone and use it with one hand. The e2e suite
   cannot see this.

Commit: `feat(web): layout that works on a phone screen`.

#### Task 15: ICE servers and the relay, wired end to end

Files: `web/src/lib/webrtc.ts`, `web/src/lib/client.ts`, `web/src/lib/config.ts`,
`e2e/transfer.spec.ts`.

Steps:
1. RED: the e2e test asserts the app asks for TURN credentials and passes them to the
   peer connection when a relay is needed, and that the credential is not in the bundle.
2. GREEN: `createPeer` takes the ICE servers from the runtime config. When a direct
   candidate fails, the app asks for a short-lived credential and retries with the relay.
3. The log says which candidate pair was chosen: `host`, `srflx` or `relay`. That is the
   honest answer to "did this go over the local network, through a STUN server, or
   through a relay".
4. **Manual check:** block UDP on both sides and watch the `relay` candidate pair appear.

Commit: `feat(web): ice servers from the runtime config with a turn fallback`.

#### Task 16: A phone that goes to sleep

Files: `web/src/lib/heartbeat.ts`, `web/src/lib/client.ts`, `web/tests/heartbeat.test.ts`.

Steps:
1. RED: `heartbeat.test.ts` — the heartbeat counts missed beats and reports a dead
   connection after the timeout; a live connection never reports one.
2. GREEN: the client pings every 3 seconds. A `visibilitychange` handler warns the user
   to keep the tab open, because a backgrounded phone browser stops its timers and may
   drop the data channel.
3. When the connection is dead, the client says so and offers to start over, instead of
   spinning forever.
4. **Manual check:** lock the phone during a transfer and come back. The other side must
   show a clear failure, not a spinner.

Commit: `feat(web): heartbeat and a warning when the tab goes to sleep`.

#### Task 17: CI, docs and the public release of Phase 2

Files: `.github/workflows/ci.yml`, `README.md`, `docs/ROADMAP.md`, `docs/THREAT_MODEL.md`,
`docs/SELF_HOSTING.md`, `plan/plan.md`.

Steps:
1. `docs/SELF_HOSTING.md` — the Oracle, DuckDNS, Caddy and coturn steps, written so a
   beginner can follow them without guessing.
2. `README.md` says Phase 2 is out, and what it still cannot do.
3. `docs/THREAT_MODEL.md` gets the honest limits of this phase.
4. `docs/ROADMAP.md` moves Phase 2 to done.
5. The manual checklist below is run and ticked. Every item needs a real phone.
6. Tag `v0.2.0-phase2`.

Commit: `ci: github actions, self-hosting guide and phase-2 release`.

**What Phase 2 changed in this plan** (each of these was wrong or ambiguous when the phase
was written, and the plan was corrected while breaking it down):

| Plan said | Now | Why |
|---|---|---|
| Session create and join are socket.io events | They are HTTP routes; socket.io is left with signalling only | A session is a thing with a lifetime and a row in a database, not a socket event. One way to do it is easier to reason about |
| "The client posts the session code, the server stores it" | The **browser** makes the secret and the server keeps only `SHA-256(S)` | The plan's own key table says the server holds only the hash. The code is a handle, not a credential |
| The session code is the only thing needed to join | Joining also needs the secret's hash, or `BAD_PROOF` | A 6-character code has 32^6 possibilities and is spoken out loud. It cannot be the credential |
| `infra/` files listed in the filesystem design | Written in three setup tasks at the top, not one lump | Caddy, coturn and the VPS are three different machines-worth of work, and only one of them is code |
| Phase 2 is two weeks of tasks | Seventeen briefs | The old list had 13 items, several of them a whole afternoon. A brief is small enough to finish and test in one sitting |
| "Add the security headers in Phase 3" | Caddy sets them in Phase 2 | The headers are one line of config on the box that already exists. Doing them in Phase 3 means going back to the server later |

**Risks and traps**

- **Safari is the hard case.** Test on iPhone first, not last. Expect: `createImageBitmap` options differ, download via `<a download>` does not work, and the share sheet is the only save path.
- **Save on iOS.** `showSaveFilePicker` does not exist in Safari. Provide two paths: `navigator.share` with the file (works on iOS), and a Blob URL opened in a new tab for manual "Save to Files". Never auto-open.
- **Backgrounding the phone kills the socket.** When the screen locks or the browser is backgrounded, Safari suspends timers and may drop the data channel. Add a `visibilitychange` warning ("keep this tab open"), and detect a dead connection with a heartbeat every 3 s, reconnecting the whole session if the socket dies.
- **Oracle capacity errors.** Signup may fail repeatedly. Have a fallback list: Hetzner CX22 (~€4/mo, 10 minutes to provision) — pay for one month only while you need it, cancel after the demo.
- **Idle reclamation.** Oracle can stop idle instances. A systemd timer that pings `/healthz` every 5 minutes keeps it awake, and a cron job restarts it if down.
- **TURN does not work if the WebSocket signalling is on a different origin than the page** — mixed content and CORS. Same origin, always.

**Manual test checklist**

- [ ] Phone on mobile data, PC on campus Wi-Fi (different networks) — transfer works.
- [ ] Phone on campus Wi-Fi, PC on mobile hotspot — transfer works.
- [ ] Both on the same Wi-Fi — works, and uses a host/LAN candidate (visible in stats).
- [ ] The TURN relay candidate appears when the direct path fails (simulate with a firewall rule blocking UDP, or use a network that isolates clients).
- [ ] The QR scans with the phone's **native camera app** and opens the session — no in-app camera, no permission prompt.
- [ ] Typing the 6-character code manually also works.
- [ ] On the PC, `ls` in the Downloads folder shows **nothing** until Save is clicked; after Save, the file is there and byte-identical.
- [ ] On iPhone, the file appears in Files after Save, with the correct name.
- [ ] The session URL is gone from the browser's address bar right after joining (the fragment was stripped).
- [ ] Killing the phone's browser mid-transfer shows a clear failure on the PC, not a spinner forever.

**Done when:** a file goes from a real iPhone to a real laptop over the public internet, with TURN as fallback, no disk writes before Save, and `v0.2.0-phase2` tagged.

---

### Phase 3 — Lockbox (the security phase)

**Goal:** the session becomes genuinely private and self-destructing. This is the phase that makes the project different from a file sender.

**Tasks**

1. `web/src/lib/crypto.ts` — add: `deriveSignalKey`, `deriveFileKey(password, salt)` via `PBKDF2-SHA256` 600,000 iterations, `deriveChunkKey(fileKey, index)` via HMAC, `encryptChunk`, `decryptChunk`, `deriveCheckWords(fileKey)`, `encryptManifest`, `decryptManifest`.
2. Encrypt **every** socket.io payload under `signalKey` (AES-GCM, fresh random nonce, base64). The server relays opaque strings. The relay code path in `server/src/signaling.ts` becomes a pure `emit` of a ciphertext string.
3. Server stores `secret_hash = SHA-256(S)` only. Client generates `S` and sends only its hash at creation. On join, the client sends the same hash as proof of possession.
4. Password UI: password field with a strength meter (zxcvbn), and a **hard rule** — the Send button is disabled unless the password is 16+ characters, or 4+ words from the bundled 256-word list. A diceware generator ("suggest a strong phrase") button. The reason is printed in the UI: "a short password can be cracked offline by anyone who copies this file".
5. Three-word check: both sides show 3 words from a 256-word list derived from the file key. The receiver types the password first, then the words appear; both humans compare them out loud.
6. **Receiver approval**: the sender sees a "device wants to connect" request with the peer's ID and waits for approval. Optional approval of the *receiver* by the sender, and always an explicit "Accept file" action on the receiving side.
7. **Real expiry**: server-side `expires_at`; the sweeper closes the room and emits `session:expired`; clients also run their own countdown and refuse to transfer past expiry. Expiry picker in the UI: 30 s / 5 min / 1 h.
8. **Panic wipe** button: zeroes the in-memory key material, closes the data channel, revokes object URLs, calls `POST /api/sessions/:code/revoke` (server sets `status='revoked'` and drops the room), clears `localStorage`, resets the UI, and shows a "wiped" confirmation. Add a `beforeunload` handler in no-trace mode.
9. **No-trace mode** toggle: no service worker registration, `no-store` headers honoured, no storage APIs used, and the UI hides "Install app" with the reason shown.
10. **Safe handling of incoming files**: never auto-open. Preview in memory. Show file type + size. Warn on dangerous types: `.exe`, `.msi`, `.bat`, `.cmd`, `.scr`, `.js`, `.vbs`, `.jar`, `.apk`, plus macro-enabled Office files (`.docm`, `.xlsm`, `.pptm`, `.dotm`) and `.iso`. Show a clear warning banner; the user must confirm a second time before saving.
11. **Rate limits** (`server/src/ratelimit.ts`): in-memory buckets, per IP: max 10 sessions created per hour, max 5 joins per session, max 60 messages per minute per socket. Return `429`-style error payloads.
12. **Abuse kill switch**: `ENABLE_RELAY=false` and `MAX_SESSION_SECONDS` env caps. A server-side flag can disable session creation entirely.
13. **Metadata minimisation on the wire**: the manifest (filename, size, type, chunk count) is encrypted under the file key. The server sees only a ciphertext blob.
14. **Security headers** on every response: `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self' wss:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, `Strict-Transport-Security: max-age=31536000; includeSubDomains`.
15. Tests: known-answer tests for every derivation (fixed vectors so a refactor cannot silently change the format), plus a round-trip test that a wrong password fails to decrypt.

**Risks and traps**

- **PBKDF2 on an old phone.** 600,000 iterations may take 5–15 s on a low-end device. Show a progress state ("deriving key…"), and if it exceeds 3 s offer the optional Argon2id path.
- **A nonce reused across chunks.** Impossible by construction here (distinct derived key per chunk), but the tests must **prove** it: a test asserts `chunkKey_i !== chunkKey_j` for `i !== j`.
- **Expiry that only lives in the browser.** The server must close the room. Test by letting the session expire and confirming the server refuses new joins and deletes the row.
- **Panic wipe that misses something.** A checklist in the code: keys, channels, peer connection, object URLs, sessionStorage, localStorage, service worker registration (in normal mode), and the server-side revoke call. Test it and then grep the code for leftovers.
- **Rate limits that lock out a classroom.** One shared NAT IP means 30 students behind one IP share a bucket. Make the limits per-IP-per-hour but generous, and allow override via env.
- **The password never reaching the server.** Verify by inspecting every network request in DevTools — nothing but the ciphertext and the hash should appear.

**Manual test checklist**

- [ ] With DevTools open on the PC, the network tab shows **no** filename, no password, and no key material in any request or WebSocket frame.
- [ ] A wrong password produces a clear error and the file never appears.
- [ ] The three-word check matches on both screens with the correct password and mismatches with a wrong one.
- [ ] The sender must explicitly approve before any bytes flow.
- [ ] A 30 s session expires on its own; the server row disappears; a late joiner is refused.
- [ ] The panic button wipes the UI instantly and the session is dead on the server (a second attempt to join fails).
- [ ] No-trace mode: `localStorage.length === 0`, no service worker registered, no cookies set.
- [ ] A `.exe` and a `.docm` show the danger warning and require a second confirmation.
- [ ] A received file is **not** opened automatically — the preview shows, and disk writes happen only after Save.
- [ ] Rate limit: creating 11 sessions in an hour from one IP gets the 11th refused.

**Done when:** the network tab proves the server sees nothing sensitive, expiry is enforced by the server, the panic button works, and `v0.3.0-phase3` is tagged.

---

### Phase 4 — Scrubber (the differentiator)

**Goal:** strip metadata from images, HEIC, PDFs and DOCX in the browser, and tell the user exactly what was removed.

**Tasks**

1. `web/src/lib/scrub/index.ts` — dispatcher by MIME type and extension, with a `ScrubReport` type: `{fileType, actions: ScrubAction[], warnings: string[], changed: boolean}` where `ScrubAction = {field, found, removed, method}`.
2. **Images** (`image.ts`): read the file → `createImageBitmap(blob, {imageOrientation: 'from-image'})` when supported, else read the EXIF orientation tag manually (a small, focused EXIF parser, ~120 lines) and apply the rotation to the canvas transform. Draw to canvas, `toBlob` as JPEG (quality 0.92) or PNG. Report which EXIF fields were present and dropped (GPS presence flagged separately: "GPS coordinates removed").
3. **HEIC** (`heic.ts`): try native decode first (`createImageBitmap` on Safari handles HEIC), fall back to `heic2any` → JPEG. Report: "converted HEIC to JPEG; HDR/gain-map data not preserved". Handle the LGPL obligation notice.
4. **PDF** (`pdf.ts`): `pdf-lib` loads the document, then set `Title/Author/Creator/Producer/Subject/Keywords/CreationDate/ModDate` to empty/null. Then remove the XMP metadata stream: use pdf-lib's low-level context API to find and delete the `/Metadata` object and the `/Metadata` entry in the catalog. Report each field. If the PDF is encrypted → report "encrypted PDFs cannot be scrubbed; refusing" rather than silently passing it through.
5. **DOCX** (`docx.ts`): JSZip loads the archive. Rewrite `docProps/core.xml` (blank `dc:creator`, `cp:lastModifiedBy`, blank `dcterms:created`, `dcterms:modified`, `cp:revision` reset) and `docProps/app.xml` (blank `Company`, `Manager`, `Template`). Delete `docProps/custom.xml` and `docProps/thumbnail.jpeg`. Remove `word/comments.xml`, `word/commentsExtended.xml`, `word/commentsIds.xml`, `word/people.xml`, and their entries in `word/_rels/document.xml.rels` and `[Content_Types].xml`. Then rewrite `word/document.xml` (and headers/footers) with the DOM parser: unwrap `w:ins` (keep the inner content), remove `w:del` and `w:delText` entirely, and remove all `w:commentRangeStart`, `w:commentRangeEnd`, and `w:commentReference` elements. Repack with JSZip (`DEFLATE`). Report counts: "3 comments removed, 12 tracked changes accepted, lastModifiedBy cleared".
6. **Integrity check**: after scrubbing, re-open the output with the same parser to prove it is still valid (PDF: pdf-lib re-load; DOCX: JSZip re-open and XML re-parse). If validation fails, keep the original file and say so loudly.
7. **UI** (`ScrubOptions.tsx`): per-type toggles plus a global "scrub metadata" switch, and a **"What was removed"** panel rendered from the `ScrubReport`.
8. **Honesty line**, always visible under the report: "This removes the metadata we know about. We cannot promise the file is free of everything — embedded thumbnails, printer marks, or content inside the document itself are not touched."
9. Tests: fixture files with known metadata (a JPEG with GPS EXIF, a PDF with an author, a DOCX with comments and tracked changes) — generate them in a test script so they are committed as small binaries.

**Risks and traps**

- **Orientation.** The single most common image bug. Test with a photo shot in portrait and rotated 90°.
- **Quality loss.** Canvas JPEG re-encode is lossy. Offer PNG output for graphics and let the user choose quality. Say so in the report.
- **Corrupting a DOCX.** Removing `comments.xml` but leaving the comment references in `document.xml` makes Word refuse the file. Both halves must go, together.
- **Tracked changes in more places than expected.** Tracked changes can live in `word/document.xml`, headers, footers, footnotes, and endnotes. Scan all of them.
- **`pdf-lib` rewriting the file.** pdf-lib rewrites the whole PDF, so `Producer` will come back as `pdf-lib` unless you explicitly clear it afterwards. Set it **after** saving, or the library overwrites it.
- **Encrypted PDFs.** pdf-lib throws. Report and refuse, never pass through silently.
- **Big images.** A 60 MP photo canvas can crash a phone tab. Downscale above a pixel budget (e.g. 24 MP) and report it.

**Manual test checklist**

- [ ] A JPEG with GPS EXIF comes out with no EXIF at all, and correctly oriented (both portrait and rotated).
- [ ] `exiftool` (or Windows file Properties) shows no author/GPS on the scrubbed JPEG.
- [ ] An HEIC from an iPhone converts to a JPEG that opens and looks right.
- [ ] A PDF with author/creator/producer comes out with those fields empty, and the XMP stream is gone.
- [ ] A DOCX with comments and tracked changes opens in Word with no comments and no redlines, and Word reports no repair.
- [ ] A DOCX with only a filename in `docProps` still opens normally.
- [ ] The "what was removed" panel lists each removed field for each type.
- [ ] An encrypted PDF produces a clear refusal, not a silent pass-through.
- [ ] A scrubbed file passes the sender's digest check (the scrub happens before hashing).

**Done when:** all four types scrub correctly, the report is truthful, no file gets corrupted, and `v0.4.0-phase4` is tagged.

---

### Phase 5 — Reach (networks and many receivers)

**Goal:** transfers work even on hostile networks, and one sender can reach several receivers.

**Tasks**

1. **TURN hardening**: confirm the relay path works when the direct path is blocked (test with a firewall rule, and with a campus network that isolates clients). TURN over TLS on 443 (`turns:`) as well as UDP 3478 — some networks block UDP but allow 443.
2. **coturn credentials**: implement `/api/turn-credentials` returning a short-lived username (`expiry:client`) and HMAC-SHA1 password. Verify the client can only use the relay for a bounded window. Never ship the shared secret to the client.
3. **TURN abuse protection**: `--denied-peer-ip` for private ranges, `--no-multicast-peers`, `--max-burst`, connection caps, and a server-side TURN session quota.
4. **Broadcast mode**: sender opens one data channel per receiver. The server tracks the room's peer list, caps it (default 10, configurable), and relays the offer to each new receiver. The sender UI shows a live receiver list with per-peer progress and a **kick** button.
5. **Expiry picker** wired end-to-end: 30 s / 5 min / 1 h, enforced by the server, mirrored in the UI countdown.
6. **Live receiver list with kick**: `peer:list` / `peer:kick` events; kicked peers get a `peer:kicked` message and their data channel is closed.
7. **Streaming large files**: prove a 2 GB file streams on an old phone without a crash. Use `File.slice()` + `arrayBuffer()` per chunk (never read the whole file), assemble into a `Blob` from chunk parts, and cap a configurable max size (default 2 GB) with a clear message above it.
8. **Memory discipline**: the receiver holds chunk parts as `Blob` parts (browser-managed, not one giant JS array); the sender reads one chunk at a time. Test with the old phone.

**Risks and traps**

- **One sender, N data channels** means N peer connections on the phone. Watch memory and CPU with 10 receivers.
- **TURN relay bandwidth cost.** A free-tier VPS has a monthly bandwidth allowance. 2 GB files relayed will eat it. Put a soft warning in the docs and cap the max relayed size in config.
- **TURN over TLS needs a cert coturn can read.** Point coturn at Caddy's certificate files; check permissions and that the cert path does not rotate unexpectedly.
- **Kick is not instant if the peer ignores the message.** The server also removes it from the room, so no further signalling reaches it; the existing data channel may still work until the sender closes it. The sender closes it explicitly.
- **The old phone may not survive 2 GB.** Set a per-device cap based on `navigator.deviceMemory` if available, and show a clear message.

**Manual test checklist**

- [ ] A transfer succeeds with UDP blocked on both sides (TURN over TLS on 443 used; visible in the stats panel as a `relay` candidate pair).
- [ ] TURN credentials expire: an old credential is rejected by coturn after its window.
- [ ] Broadcast: the PC sends to 5 phones at once; all 5 receive the whole file; the list shows 5 entries with live progress.
- [ ] The 11th receiver is refused by the server (cap at 10).
- [ ] Kick removes a receiver from the list and its transfer stops.
- [ ] The expiry picker works for all three values and the session really dies at the deadline.
- [ ] A 2 GB file streams on the old phone without a crash or an out-of-memory error.
- [ ] The file over the wire is byte-identical to the source.

**Done when:** the transfer survives a blocked-UDP network, broadcast to 10 works, kick works, and `v0.5.0-phase5` is tagged.

---

### Phase 6 — Relay (server-side storage with a hard TTL)

**Goal:** the mode where the server really does hold bytes — with encryption, a real TTL, atomic download limits and delete-after-download.

**Tasks**

1. `server/src/relay.ts` — `POST /api/relay/:sessionId/blob` (chunked upload of ciphertext, server stores opaque bytes), `GET /api/relay/:objectId` (download), `DELETE`.
2. Storage layout: `data/relay/<yyyy-mm-dd>/<objectId>.bin`, created with mode `0600`. The server stores **ciphertext only** — the client encrypts under the file key before upload, exactly as in direct mode.
3. **TTL**: `expires_at` in the row; the sweeper unlinks the file and deletes the row. A `GET` on an expired object returns 410.
4. **Atomic download counter** (the race-condition trap): inside a single SQLite transaction,
   `UPDATE relay_objects SET downloads_used = downloads_used + 1 WHERE id = ? AND (download_limit = 0 OR downloads_used < download_limit)` — then check `changes === 1`. If zero, the limit is exhausted → 403. Because the update and the check are one statement inside `BEGIN IMMEDIATE`, two simultaneous downloads cannot both succeed.
5. **Delete after download**: when `download_limit = 1`, the successful download deletes the file and the row inside the same transaction. A failed or aborted download must **not** burn the only allowed download: the counter increments only **after** the response stream is fully written, and the row is deleted only after a successful full write. Test the aborted-download case.
6. **View-only mode**: the relay serves the file through an inline viewer route that renders the content in a sandboxed iframe with `sandbox` (no scripts) — never `Content-Disposition: attachment`, never `Content-Type` sniffed as active. PDF and images render; anything else downloads.
7. **Abuse protection**: per-IP upload quota, a global disk quota (config, default 2 GB) with a friendly "relay storage is full" message, per-session blob count limit, a max blob size, and the `ENABLE_RELAY` kill switch.
8. **Relay honesty in the UI**: in direct mode, the download-limit control is disabled with the text "a download limit cannot be enforced in direct mode — the receiver already holds the bytes. It works in relay mode." (Rule 9.)
9. **Scrubbing applies to relayed files too** — the same pipeline runs before upload.

**Risks and traps**

- **Counter races.** Two clicks, two downloads, both counted. The single-statement conditional update inside a transaction is the fix; test it with 10 parallel requests against a limit of 1 and assert exactly one 200.
- **Aborted downloads.** If you increment before streaming, a client that disconnects halfway burns the download. Increment after the successful write.
- **Orphaned files.** The sweeper's file-first, row-second order plus the startup orphan sweep handles a crash mid-delete.
- **Full disk.** The quota must be enforced before writing, and the sweeper must free space on expiry, otherwise the relay wedges.
- **Serving user content as active content.** A stored HTML file served from your origin with `text/html` is a stored XSS against your own domain. Always serve with `Content-Disposition: attachment` + `application/octet-stream`, or use the sandboxed viewer with a strict `Content-Security-Policy`.
- **Disk space on a free tier.** Oracle's free tier has a small boot volume. Watch it; keep the relay quota low.

**Manual test checklist**

- [ ] An encrypted blob is uploaded and downloaded; the bytes match.
- [ ] The server-side file on disk is ciphertext — opening it in a hex editor shows no filename or plaintext.
- [ ] A download limit of 1: the first download succeeds, the second gets 403.
- [ ] Ten simultaneous download requests against a limit of 1 → exactly one 200, nine 403.
- [ ] An aborted download (client disconnects mid-stream) does **not** consume the download; the retry still succeeds.
- [ ] Delete-after-download removes the file from disk and the row from the DB.
- [ ] An expired object returns 410 and the file is gone from disk.
- [ ] The server refuses uploads once the disk quota is reached, with a clear message.
- [ ] An uploaded `.html` file, when requested, does not execute in the site's origin (sandbox or attachment only).
- [ ] The relay kill switch stops uploads immediately.

**Done when:** the counter is provably atomic, the TTL is enforced by the server, the relay stores only ciphertext, and `v0.6.0-phase6` is tagged.

---

### Phase 7 — Toolbox (small editing tools)

**Goal:** the light editing tools. Keep them small — this is where scope creep lives.

**Tasks**

1. **Crop / rotate / resize** on the canvas (images). Burn the result into pixels — the output is a new raster image, not an editable layer.
2. **Redaction**: the black box is drawn **into the canvas pixels** and the canvas is re-encoded. There is no "hide" layer to reveal. (The brief's fake-redaction trap.)
3. **Watermark**: text drawn into pixels, or into the PDF page content stream.
4. **PDF tools** with pdf-lib: merge, split, reorder, delete pages, and extract pages.
5. **PDF redaction**: pdf-lib can draw a filled rectangle, but a rectangle over text is not a true redaction — text under it stays selectable. For real redaction, rasterize the page with **pdf.js** onto a canvas, burn the boxes into the pixels, and rebuild a new image-only PDF. Implement it that way and say so in the UI.
6. **Multi-file zip with one password**: build the zip with JSZip, then encrypt the whole archive under one password-derived key; the receiver enters one password and gets the bundle. Or: one password per file, chosen at zip time.
7. **Quick text / clipboard transfer**: a text box on the Send tab that sends the text as a virtual file (`note.txt`); on the Receive tab, a text preview with a copy-to-clipboard button (with a manual-select fallback, since clipboard read needs permission).
8. **Optional ffmpeg.wasm**: lazy-loaded only when the user asks for a video conversion (format change, extract audio, thumbnail). Use the **non-GPL** core build. `core-mt` needs `SharedArrayBuffer` → serve those assets with `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` **on that route only**, and verify the rest of the app still works. Show a clear "first run downloads ~30 MB" notice because it breaks the "no trace" promise — the browser cache will hold it.
9. **Optional in-app QR scanner** (off by default, on by explicit opt-in) using `html5-qrcode`. Explain the privacy cost in the UI before enabling it.

**Risks and traps**

- **Scope creep.** Every tool must be small. Rule for this phase: no tool may gain more than three options. If it needs more, it is a new project.
- **Fake redaction.** A rectangle over text is not redaction. Rasterize, or the text is still extractable.
- **ffmpeg.wasm breaks the no-trace promise.** It is ~30 MB of WASM that the browser caches. Say so plainly and keep it optional.
- **COOP/COEP breaks other things.** Applying cross-origin isolation to the whole app can break images or embeds. Scope the headers narrowly and test the whole app after.
- **pdf.js is heavy** (~1 MB) and needs a worker. Lazy-load it behind the PDF redaction feature only.
- **Clipboard permissions.** `navigator.clipboard.readText` can be blocked; always provide the manual paste fallback.

**Manual test checklist**

- [ ] Crop, rotate and resize produce a new image whose pixels are the final result.
- [ ] A redaction is burned in — the redacted text cannot be found by searching the extracted text of the output file.
- [ ] A watermark survives re-saving the output in another tool.
- [ ] PDF merge of two 3-page PDFs produces 6 pages in the right order; split and reorder work.
- [ ] PDF redaction produces an image-only PDF with no extractable text under the boxes.
- [ ] A zip of 3 files opens with one password.
- [ ] Text transfer round-trips and the copy button works, plus the manual fallback.
- [ ] The ffmpeg conversion works and the ~30 MB notice appears before it starts.
- [ ] The app still works normally with the ffmpeg feature never used (no COOP/COEP breakage).
- [ ] The whole phase stayed small — no tool has more than three options.

**Done when:** every tool above works and stays small, and `v0.7.0-phase7` is tagged.

---

### Phase 8 — Release (hardening, docs, the real name)

**Goal:** make it safe to hand to someone else.

**Tasks**

1. **Security review**: `npm audit` (and `npm audit --omit=dev`), a dependency licence scan, a CSP audit with a real report, secrets scanning (`git grep` for keys, `.env` never committed, `.env.example` committed), `git log` review for anything sensitive.
2. **Security headers audit**: verify every header from Phase 3 in the production response, plus `Cross-Origin-Resource-Policy`.
3. **Cross-browser matrix**: Chrome, Edge, Firefox, Safari (desktop + iOS). Record a table of what works and what does not. Any known-broken combination gets an honest note in the README, not a silent gap.
4. **Real-device testing**: iPhone Safari (old phone too), Android Chrome, Windows laptop. The full user journey on each: create session, scan, approve, transfer, verify, save, panic.
5. **PWA install**: a manifest, icons, and a service worker that caches **only the app shell** — never a user file. Verify by inspecting the Cache Storage in DevTools after a transfer: no file bytes there. In no-trace mode, no service worker at all.
6. **Threat model docs**: `docs/THREAT_MODEL.md` — the same content as the in-app section, expanded. `docs/SELF_HOSTING.md` — a step-by-step Oracle + DuckDNS + Caddy + coturn guide that a beginner can follow.
7. **Licences**: `LICENSE` (MIT), `docs/LICENSES.md` with every dependency and its obligations, the LGPL notice for libheif and the ffmpeg build, and the full text of every GPL-adjacent notice required.
8. **README**: what it is, what it protects and what it cannot, a 5-minute quick start, self-hosting, the architecture diagram, the phase-by-phase history, and an honest limitations section.
9. **`SECURITY.md`**: how to report a vulnerability, a supported-versions table, and a response-time promise.
10. **`docs/ROADMAP.md`**: what is done, what is planned, what is deliberately not planned.
11. **Name**: check availability of the final name — `.org`/`.app`/`.dev` domain, GitHub org, npm, the major app stores, and a trademark search for the obvious classes. The codename stays until this passes.
12. **Repo visibility** — decided: **public from Phase 1**, MIT licence.
13. **CI hardening**: dependency review action, `npm audit` in CI, a scheduled weekly run.

**Risks and traps**

- **A service worker that caches user files.** The single worst possible bug for this project. The cache allowlist must name exact app-shell URLs, never a wildcard, and never a blob or API response. Add a CI check that greps the built service worker for wildcard cache rules.
- **The old phone breaks something in Safari.** Test it early in this phase, not at the end.
- **A name that is already taken.** Do the search before printing anything on the UI.
- **A public repo exposes the early code.** That is fine, but never commit secrets, `.env`, or a real TURN secret.

**Manual test checklist**

- [ ] `npm audit` reports zero high/critical vulnerabilities (or each one is documented with a reason).
- [ ] Every dependency in `docs/LICENSES.md` matches `npm ls --all`.
- [ ] The security headers are present on every response (verified with `curl -I`).
- [ ] The CSP blocks a test inline script and a test external script.
- [ ] After a file transfer, the browser's Cache Storage contains only app-shell URLs — no file bytes.
- [ ] The full journey passes on iPhone Safari, Android Chrome and Windows Chrome.
- [ ] The PWA installs and launches, and the no-trace mode does not register a service worker.
- [ ] The README's quick start works from a clean clone on a machine with no prior setup.
- [ ] `SECURITY.md` and `THREAT_MODEL.md` exist and match the in-app wording.
- [ ] The final name is confirmed available before it appears in the UI.

**Done when:** the README's quick start works from a clean clone on a machine you have never used, the security review is clean, the licences are documented, and `v0.8.0-phase8` is tagged.

---

## Verification strategy

### Automated

| Level | Tool | What it covers |
|---|---|---|
| Unit | Vitest | Key derivation known-answer vectors, chunk encryption round trip, wrong-password failure, scrubber functions per type, DB queries, the atomic download counter |
| Integration | Vitest + supertest | Session create/join/expire/revoke, relay upload/download lifecycle, the sweeper deleting expired rows and orphaned files |
| End-to-end | Playwright, two browser contexts in one test | Two tabs: create session → join → offer/answer → transfer a file → digest matches → download the received bytes and compare |
| Security | Vitest | Assert the WebSocket payload on the wire is ciphertext (assert the raw frame does not contain the filename) |
| Build | CI | Typecheck, lint, unit, integration, e2e, `npm audit`, service-worker cache-rule grep |

The Playwright two-context test is the highest-value automated test in the project — it exercises the entire core loop without a phone.

### Manual, per phase

Each phase has its own checklist above. Phases 2, 3, 5 and 6 have checklists that **must** be run on real hardware before the tag.

### Definition of done, for every phase

1. The phase's checklist passes on real devices where the phase involves the network or crypto.
2. `npm test` and `npm run typecheck` are green in CI.
3. The README and the in-app UI match the actual behaviour — no feature is claimed that is not working.
4. A commit exists, a tag exists, and `docs/ROADMAP.md` is updated.

---

## Licensing and cost

### Cost

| Item | Cost | Notes |
|---|---|---|
| Oracle Cloud Always Free VPS | **$0** | Free tier: 4 ARM cores / 24 GB RAM (Ampere A1) or 1 GB AMD micro. Signup capacity errors are common; the fallback is a €4 Hetzner CX22. Idle reclamation → keep-alive cron. |
| Domain | **$0** | DuckDNS subdomain (`name.duckdns.org`), or `sslip.io` / `nip.io` for testing. Real domain only needed for the final name. |
| HTTPS certs | **$0** | Caddy + Let's Encrypt, automatic renewal. |
| TURN bandwidth | **$0** within the free tier allowance** | Watch it — relaying a 2 GB file is expensive in bandwidth. Cap relayed sizes. |
| npm dependencies | **$0** | All permissive licences. |
| ffmpeg.wasm | **$0** | LGPL build only. |
| **Total** | **$0 – €4 per month** | €4 only if Oracle signup fails. |

### Licensing

- The project is **MIT**. The `LICENSE` file ships with it.
- Every dependency is MIT, Apache-2.0 or LGPL — see `docs/LICENSES.md` for the full inventory.
- **GPL/AGPL implications, explicitly checked:**
  - `coturn` is GPL-2.0. It runs as a **separate process** and is not linked into or redistributed with our code. We ship a `Dockerfile` that installs it from the official image. This is aggregation, not distribution of a derivative work. We do, however, offer the coturn source as-is via the image's source link, satisfying the GPL's source-offer requirement for the binary we distribute in the image.
  - `libheif` (inside `heic2any`) is **LGPL-2.1**. The LGPL permits use in a larger work provided the user can relink against a modified version. We satisfy this the easy way: we ship the unmodified `libheif` WASM binary **plus its corresponding source code** (or a written offer), and we do not modify it. `docs/LICENSES.md` carries the notice.
  - The ffmpeg.wasm build must be the **non-GPL** one. The `x264`/`x265` encoders are GPL, so any build including them would make the bundle GPL. We do not include them; we only need container remuxing and format conversion, which the LGPL build covers.
  - **Nothing AGPL** is used, so there is no network-use clause to worry about.
- A licence check is a Phase 4 and Phase 8 task, and the inventory is re-verified in CI with `license-checker` or `npx license-checker --summary`.

---

## Timeline

Assumption: 20+ hours per week, one developer, and the hardware decisions already made.

| Week | Phase | Milestone at the end of the week |
|---|---|---|
| 1 | Phase 1 | Two tabs transfer a file, digest matches, CI green, `v0.1.0-phase1` |
| 2 | Phase 2a | VPS + DNS + HTTPS + coturn, session codes, QR, phone joins |
| 3 | Phase 2b | Real phone-to-PC transfer with TURN fallback, in-memory preview + Save, `v0.2.0-phase2` |
| 4 | Phase 3a | Encrypted signaling, key derivation, password + strength rules, three-word check |
| 5 | Phase 3b | Approval, server-side expiry, panic wipe, no-trace mode, rate limits, `v0.3.0-phase3` |
| 6 | Phase 4a | Image + HEIC scrubbing with a truthful report |
| 7 | Phase 4b | PDF + DOCX scrubbing, validation that nothing is corrupted, `v0.4.0-phase4` |
| 8 | Phase 5 | TURN over TLS hardened, broadcast to 10, kick, expiry picker, 2 GB streaming, `v0.5.0-phase5` |
| 9 | Phase 6 | Relay with TTL, atomic counter, delete-after-download, view-only, abuse limits, `v0.6.0-phase6` |
| 10 | Phase 7 | Crop/rotate/resize, burned-in redaction, PDF tools, zip, text transfer, optional ffmpeg, `v0.7.0-phase7` |
| 11 | Phase 8a | Security review, headers, browser matrix, real-device matrix, PWA shell-only cache |
| 12 | Phase 8b | README, SECURITY.md, licences, self-hosting guide, final name, `v0.8.0-phase8` |

**Realistic expectation:** 12 weeks at 20+ hrs/week is achievable but tight. The three weeks most likely to overrun are **Phase 4** (scrubbing edge cases), **Phase 5** (TURN on real campus networks), and **Phase 8** (cross-browser bugs on the old phone). If you slip, slip in this order: cut Phase 7's ffmpeg, cut the in-app QR scanner, cut the toolbox entirely — **never** cut Phase 3 or 4, which are the whole point of the project.

**If the pace drops to 10 hrs/week:** 12 weeks becomes 24 weeks. The phase order stays the same; only the calendar moves.

---

## UI direction

Single page, dark, minimal, slightly cyber-themed. Section order, top to bottom:

1. **Intro** — one paragraph, plus the one-line promise ("the server never sees your file").
2. **How it works** — a 4-step diagram: scan → approve → encrypted → save.
3. **Portal** — **Send** tab and **Receive** tab.
   - *Send*: file picker → sharing mode (Direct / Broadcast / Private) → password with a strength meter → expiry (30 s / 5 min / 1 h) → download limit (disabled with an honest note in direct mode) → toggles for metadata scrubbing, receiver approval, view-only, no-trace mode.
   - *After creating a session*: QR code, big session code, countdown, three-word check, live log, panic button.
   - *Receive*: code + password entry, then the three-word check.
4. **What it protects and what it can't** — the threat model, in two columns: green for protected, amber for not.
5. **Feature list**.

Visual rules: one accent colour, monospace for codes and hashes, no animation beyond a progress bar and a countdown, everything readable at a glance from across a desk, and every destructive action (panic wipe) behind a confirm.

---

## Open decisions

| # | Decision | Options | When |
|---|---|---|---|
| 1 | **Repository visibility** | **DECIDED: public from Phase 1, MIT licence.** | Locked in. The README opens with "Phase 1 of 8 — expect rough edges" so early visitors are not confused by an unfinished app. A public repo is a portfolio piece, which is worth a lot for a cybersecurity student, and it doubles as free bug reports and device testing. Never commit `.env`, the TURN shared secret, or a real server address — use `.env.example` and dummy defaults in `config.ts`. |
| 2 | Final project name | `EasyDrop` is a codename | Phase 8 — domain, GitHub org, npm, trademark search |
| 3 | Argon2id vs PBKDF2 | PBKDF2 (built in, OWASP-recommended) vs Argon2id via `hash-wasm` | Phase 3 — decide after measuring PBKDF2 time on the old phone |
| 4 | Broadcast cap | 10 receivers (as proposed) | Phase 5 — confirm after measuring the sender's CPU with 10 channels |
| 5 | Max file size | 2 GB default, configurable | Phase 5 — confirm against the old phone's memory |

---

## Execution rules for whoever builds this

1. **One phase at a time.** Do not start Phase N+1 until Phase N's checklist passes and the tag exists.
2. **TDD.** Every task in the plan states the exact function name, the exact file, and the test that proves it. Write the test first.
3. **Commit often, tag per phase.** Small atomic commits; one tag per phase.
4. **The hard rules from the brief are inviolable:**
   1. The server never sees file contents, passwords or keys.
   2. Web Crypto API only. Never invent custom crypto.
   3. All randomness from `crypto.getRandomValues` / `crypto.randomInt`. Never `Math.random`.
   4. Never reuse an AES-GCM nonce with the same key.
   5. Convert, edit and scrub in the browser only, never on the server.
   6. Password checks are never server-only.
   7. Expiry uses real server TTLs, not just a browser timer.
   8. No `localStorage`, no cookies, no caching of user files.
   9. Be honest in the UI. "Delete after download" cannot work in direct P2P mode. Screenshots and compromised PCs cannot be defended against.
   10. Free, permissively licensed libraries only. Run your own STUN/TURN and signaling.
5. **Honesty rule.** If a feature does not work on a device, say so in the README and in the UI. Do not paper over it.
6. **When you hit something in this plan that is wrong, fix the plan** and note the change in the commit message.

---

## Appendix A — Message protocol (shared/protocol.ts)

All socket.io payloads are encrypted except the envelope. The envelope carries only routing information the server needs.

```ts
type Envelope =
  | { t: 'session:create'; code: string; secretHash: string; mode: Mode; expiresInSec: number }
  | { t: 'session:join'; code: string; secretHash: string }
  | { t: 'signal'; to: string; payload: string }       // payload = AES-GCM ciphertext, base64
  | { t: 'peer:approve'; peerId: string; ok: boolean }
  | { t: 'peer:kick'; peerId: string }
  | { t: 'session:expired' }
  | { t: 'session:revoked' }
  | { t: 'error'; code: ErrorCode; message: string };

type Mode = 'direct' | 'broadcast' | 'private';
type ErrorCode =
  | 'SESSION_NOT_FOUND' | 'SESSION_EXPIRED' | 'SESSION_REVOKED'
  | 'BAD_PROOF' | 'PEER_LIMIT' | 'RATE_LIMITED' | 'RELAY_DISABLED'
  | 'QUOTA_EXCEEDED' | 'BAD_REQUEST';
```

Data-channel messages (all inside the AES-GCM channel):

```ts
type WireMessage =
  | { t: 'manifest'; name: string; size: number; mime: string; chunks: number; digest: string }
  | { t: 'chunk'; i: number; data: ArrayBuffer }        // [index][ciphertext][tag]
  | { t: 'done'; digest: string }                        // SHA-256 tree digest
  | { t: 'abort'; reason: string };
```

## Appendix B — Constants (shared/constants.ts)

```ts
export const CHUNK_SIZE = 16 * 1024;          // 16 KB
export const SESSION_CODE_LEN = 6;
export const SESSION_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no I O 0 1
export const PBKDF2_ITERATIONS = 600_000;
export const KEY_BITS = 256;
export const NONCE_BYTES = 12;                // AES-GCM
export const TAG_BYTES = 16;                  // AES-GCM
export const TURN_CRED_TTL_SEC = 3600;
export const EXPIRY_OPTIONS_SEC = [30, 300, 3600];
export const MAX_PEERS_DEFAULT = 10;
export const MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024;  // 2 GB
export const RELAY_DISK_QUOTA_BYTES = 2 * 1024 * 1024 * 1024;
export const CHECK_WORD_COUNT = 3;
export const CHECK_WORDLIST_SIZE = 256;
export const HEARTBEAT_MS = 3000;
export const SESSION_SWEEP_MS = 30_000;
```
