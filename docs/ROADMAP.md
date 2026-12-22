# Roadmap

| Phase | Name | Tag | Status |
|---|---|---|---|
| 1 | Handshake — two tabs, one machine | `v0.1.0-phase1` | **done** |
| 2 | Phone to PC — HTTPS, QR pairing, TURN | `v0.2.0-phase2` | not started |
| 3 | Lockbox — encryption, expiry, panic wipe | `v0.3.0-phase3` | not started |
| 4 | Scrubber — metadata removal | `v0.4.0-phase4` | not started |
| 5 | Reach — TURN, broadcast | `v0.5.0-phase5` | not started |
| 6 | Relay — TTL blob storage | `v0.6.0-phase6` | not started |
| 7 | Toolbox — editing tools | `v0.7.0-phase7` | not started |
| 8 | Release — hardening and docs | `v0.8.0-phase8` | not started |

Every phase ends in a working, testable prototype with a commit and a tag. The detailed plan is
[plan/plan.md](../plan/plan.md).

## Phase 1 checklist

Done, and verified by the automated tests:

- [x] Two tabs join the same 6-character code.
- [x] A 1 MB file transfers with a visible, monotonic progress bar.
- [x] Progress reaches 100 % exactly once and the transfer completes.
- [x] The received bytes are identical to the sent bytes, byte for byte.
- [x] The tree digest matches on both sides.
- [x] A 100 MB file transfers without the tab becoming unresponsive (3.9 s locally), and
      `bufferedAmount` stays bounded by the 256 KB high-water mark.
- [x] Closing the sending tab mid-transfer ends with an error, not a hang.
- [x] The app reports the selected candidate pair (`host`, `srflx` or `relay`).
- [x] `npm test`, `npm run typecheck` and `npm run test:e2e` are green.

Still to do by hand, before the phase is called finished: run the two tabs in one browser window
by hand and watch the live log.
