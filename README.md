# EasyDrop

**Phase 1 of 8 — WIP.** Two tabs on one machine can already move a file over a WebRTC data
channel. Expect rough edges, no phone support yet, and no security features yet.

EasyDrop is a browser-based, no-install, no-login tool for moving files between a phone and an
untrusted shared computer. The server only introduces the two browsers — file bytes never touch
it. Later phases add client-side encryption, a metadata scrubber, and an honest threat model.

## Status

| Phase | What it gives you | State |
|---|---|---|
| 1 | Handshake: two tabs, one machine, file over WebRTC | in progress |
| 2 | Phone to PC over the internet (HTTPS, QR, TURN) | not started |
| 3 | Lockbox: encryption, passwords, expiry, panic wipe | not started |
| 4 | Scrubber: metadata removal with a report | not started |
| 5 | Reach: TURN, broadcast to many receivers | not started |
| 6 | Relay: encrypted blob storage with a hard TTL | not started |
| 7 | Toolbox: crop, redact, watermark, PDF tools | not started |
| 8 | Release: security review, docs, PWA, real name | not started |

## Running it

```bash
npm install
npm run dev:server   # signaling server on http://localhost:3000
npm run dev:web      # web app on http://localhost:5173
```

Then open two tabs of the web app: create a session in the first, join with the code in the
second.

## Licence

MIT. See [LICENSE](LICENSE). The full plan lives in [plan/plan.md](plan/plan.md).
