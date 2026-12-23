# Roadmap

| Phase | Name | Tag | Status |
|---|---|---|---|
| 1 | Handshake — two tabs, one machine | `v0.1.0-phase1`, `v0.1.1-phase1` | **done** |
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
- [x] A 100 MB file transfers without the tab becoming unresponsive (about 4 s locally), and
      `bufferedAmount` stays bounded by the 256 KB high water mark.
- [x] Closing the sending tab mid-transfer ends with an error, not a hang.
- [x] The app reports the selected candidate pair (`host`, `srflx` or `relay`).
- [x] The send tab shows who else is in the session.
- [x] `npm test`, `npm run typecheck` and `npm run test:e2e` are green.
- [x] Two tabs in one browser window, watching the live log. Driven by a script rather than
      by hand, but it is a real Chromium with two tabs in one browser: the log shows the
      handshake, the buffer size at every quarter of the file, and the digest at the end.

Fixed after the first release of the phase:

- The 100 MB transfer used to hang forever once the send buffer filled up. The browser only
  raises `bufferedamountlow` when the buffer *decreases past* the threshold, and the
  threshold sat at the same level the sender paused on, so the event never arrived. The
  threshold now sits below the pause point. See `plan/plan.md` for the full note.
- The sender used to wait forever if the other side disappeared while it was waiting for
  room in the buffer. It now fails with an error instead.
- A socket that created a second session stayed in the first room and heard about
  unrelated peers. It now leaves the old room first.

`v0.1.0-phase1` is the first release of the phase. `v0.1.1-phase1` is the same phase with
the three fixes above and the peer list, on a build that passes the whole checklist.
