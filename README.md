# EasyDrop

**Phase 1 of 8 — WIP.** Two tabs on one machine can already move a file over a WebRTC data
channel, with a progress bar and an integrity check. There is no phone support yet, and the
file is not encrypted yet. Expect rough edges.

EasyDrop is a browser-based, no-install, no-login tool for moving files between a phone and an
untrusted shared computer — a college lab PC, a library machine. The signaling server only
introduces the two browsers; the file bytes never touch it.

## What works today

- A 6-character session code that joins two browsers.
- A direct WebRTC data channel between them, with the offer/answer/ICE exchange.
- Files are cut into 16 KB chunks, sent with backpressure so the tab never freezes, and
  reassembled in order.
- A progress bar and a live log of everything that happens.
- A SHA-256 tree digest computed on both sides and compared.
- The received file stays in memory. Nothing is written to disk until you press Save.

## What does not work yet

- **No encryption of the file.** The data channel is DTLS-encrypted between the browsers, but
  the file name is sent in the clear and the traffic shape is visible. Client-side AES-GCM
  arrives in Phase 3.
- **No encrypted signaling.** Phase 3.
- **No phone support, no QR code, no HTTPS.** Phase 2.
- **No metadata scrubber.** Phase 4.
- **Sessions live in memory** and expire after five minutes. A server restart forgets them.

The full, honest list is in [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md).

## Running it

```bash
npm install
npm run build
npm start           # http://localhost:3000
```

Or for development, with hot reload:

```bash
npm run dev:server   # signaling server on :3000
npm run dev:web      # web app on :5173, proxies /ws to the server
```

Then open <http://localhost:5173> in two tabs: create a session in the first, type the code in
the second, and send a file.

## Tests

```bash
npm run typecheck    # TypeScript, all three workspaces
npm test             # unit and integration tests
npm run test:e2e     # Playwright, two real browser contexts
```

The end-to-end test moves a real file between two browsers and compares the bytes that arrived
with the bytes that were sent.

## How it is put together

| Folder | What lives there |
|---|---|
| `shared/` | The types and constants both sides use. No runtime logic of its own |
| `server/` | Node + Express + socket.io. It introduces peers and relays opaque payloads |
| `web/` | The React app: the same code runs on the phone and on the computer |
| `e2e/` | Playwright tests with two browser contexts |
| `docs/` | The threat model, the licences and the roadmap |
| `plan/` | The full project plan. This file is the spec |

`web/` never imports from `server/`, and `server/` never imports from `web/`. The only thing
they share is `shared/`.

## Licence

MIT. See [LICENSE](LICENSE) and [docs/LICENSES.md](docs/LICENSES.md).
