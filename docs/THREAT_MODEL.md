# Threat model

EasyDrop is meant for a specific situation: **your phone, and a shared computer you do not
trust** — a college lab PC, a library machine, a friend's computer.

This document says plainly what the tool protects you from and what it cannot protect you
from. It is also in the app, under "What it protects, and what it cannot".

## What EasyDrop protects against

| Threat | How |
|---|---|
| Login and session traces on the computer you do not own | No accounts, no cookies, no OAuth, no third-party scripts |
| Files left behind in the Downloads folder or the browser cache | Nothing is written to disk until the receiver presses Save |
| The phone being exposed through a USB cable | No cable, no USB debugging, no file-system access |
| The server reading the file | The server introduces the two browsers and never sees the bytes |
| The server tampering with the handshake | Phase 3 encrypts every signaling payload; a man in the middle breaks the decryption |
| A password guessable by the server or a network sniffer | Phase 3: the password never leaves the device, PBKDF2 with 600,000 rounds |
| GPS, author, comments and other metadata leaking with the file | Phase 4: the scrubber runs before sending and reports what it removed |
| A file that arrives damaged | Every chunk is hashed, and the two sides compare a SHA-256 tree digest |
| Leftovers after the session | Phase 3: panic wipe clears keys, closes the channel and revokes the session server-side |

## What EasyDrop cannot protect against

| Threat | Honest answer |
|---|---|
| A keylogger or a screen recorder on that computer | Nothing in software can stop this |
| The receiver photographing the screen or saving a copy | The bytes are already on their device |
| A phone that is already compromised | Out of scope |
| A malicious browser extension on either device | Out of scope. The app loads no third-party scripts at runtime, which shrinks the surface |
| A hostile network operator with a trusted certificate | Out of scope. The app refuses to run on a certificate error |
| **Your IP address** | The server sees it, and so does a TURN relay. Safari peers also see each other's local network address |
| **Timing and volume metadata** | Someone watching the network can tell that a file was sent and roughly how big it was |
| A modified client that ignores the expiry | Direct-mode expiry is best effort. A hard delete-on-read only exists in relay mode |
| A password captured in encrypted form | PBKDF2 makes short passwords crackable offline. That is why a minimum length is enforced |
| Perfect metadata scrubbing | Metadata hides in places no library reaches: embedded thumbnails, printer marks, the content itself. The report says what was removed, never "perfectly clean" |

## Honest limits of Phase 1

This repository is **Phase 1 of 8**. Today it is a working prototype, not a safe product:

- **The file is not encrypted yet.** The bytes travel over a WebRTC data channel, which is
  DTLS-encrypted between the two browsers, but the server and anyone on the path can still see
  the file name and the traffic shape. Client-side AES-GCM arrives in Phase 3.
- **The signaling is not encrypted yet.** The offer, the answer and the ICE candidates are
  plain JSON. Phase 3 wraps every payload in AES-GCM.
- **Sessions live in memory.** A server restart forgets them. A session expires after five
  minutes and the server then refuses new peers and drops the room.
- **There is no QR code and no phone support.** Phase 2 adds HTTPS, QR pairing and TURN.
- **The scrubber does not exist yet.** Phase 4 adds it.

A "delete after download" promise would be a lie in this phase: in direct mode the receiver
already has the bytes, so the server can never take them back. EasyDrop will only offer that
in relay mode, where the bytes really are on the server.

## Reporting a problem

Open an issue. Do not include real files, real session codes or anything personal in a public
issue.
