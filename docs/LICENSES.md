# Licences

EasyDrop is MIT licensed. Every direct dependency is MIT or Apache-2.0. Nothing here is GPL or
AGPL, so nothing "infects" the project.

| Package | Version | Licence | Where |
|---|---|---|---|
| `react`, `react-dom` | 19.3.1 | MIT | web |
| `socket.io`, `socket.io-client` | 4.8.4 | MIT | server, web |
| `express` | 5.3.0 | MIT | server |
| `vite` | 8.4.5 | MIT | web |
| `@vitejs/plugin-react` | 6.4.0 | MIT | web |
| `vitest` | 5.1.2 | MIT | all |
| `typescript` | 7.1.2 | Apache-2.0 | all |
| `tsx` | 4.23.16 | MIT | server |
| `esbuild` | 0.28.2 | MIT | server |
| `supertest` | 7.3.2 | MIT | server |
| `@playwright/test` | 1.66.1 | Apache-2.0 | root |

## Planned for later phases

These are not in the repository yet. They are listed here so the licence question is answered
before the dependency lands, not after.

| Package | Licence | Notes |
|---|---|---|
| `pdf-lib` | MIT | Phase 4, for clearing PDF metadata |
| `jszip` | MIT | Phase 4, for reading and rewriting DOCX |
| `heic2any` | MIT wrapper, **bundles libheif (LGPL-2.1)** | Phase 4. LGPL obligations: ship the libheif source or a written offer, and do not modify it. `docs/LICENSES.md` will carry the notice |
| `zxcvbn` | MIT | Phase 3, for the password strength meter |
| `qrcode` | MIT | Phase 2, generated in the browser so the secret never reaches the server |
| `hash-wasm` | MIT | Phase 3, optional Argon2id if PBKDF2 is too slow on an old phone |
| `ffmpeg.wasm` + `@ffmpeg/core` | MIT wrapper, **LGPL-2.1 ffmpeg build** | Phase 7, optional, lazy-loaded. The GPL build with x264/x265 must not be used |

## coturn

`coturn` is GPL-2.0. It runs as a **separate process** and is never linked into this code. The
Dockerfile installs it from the official image, which is aggregation, not distribution of a
derivative work of EasyDrop. The image links to the upstream source, which satisfies the GPL
source requirement for the binary that image ships.

## Checking this file

```bash
npx license-checker --summary
```

The inventory is re-verified in CI from Phase 4 onwards.
