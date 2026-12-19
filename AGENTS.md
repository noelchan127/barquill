# Barquill: notes for AI agents

Read this first, whichever AI tool you are. `CLAUDE.md` and `GEMINI.md` only point here. Keep it up to date, strictly technical and safe for a public repo: it will be made public at the first release.

## Working with the owner
- The owner reviews results, not code. Make the changes, test them, push them and report back in plain language; don't ask him to run commands, edit files, merge or tag.
- Commit as `Noel Chan <noelchan127@users.noreply.github.com>`, plus any attribution trailer your tool requires.
- Never release, or make the repo public, until the owner explicitly says so. Don't change the version for ordinary changes.

## What it is
Fully offline QR code and barcode reader and generator: Windows (Tauri, not started), Android (WebView shell) and web, from one page. GPL-3.0-or-later. **Stage: Android camera test**, to decide whether the camera inside a WebView is good enough or a native (CameraX) scanner is needed.

## Agreed scope for the first version
- Reader: live camera (torch, zoom), photos already taken, pasted or dropped images; several codes per picture; shows the full link and never opens it by itself.
- History: on by default, kept on the device, no sync. Copy, share, open, note, favourite, delete with undo, clear all, search, filter, recreate as a code, spreadsheet export, backup and restore to a file, a "don't save" switch, Wi-Fi passwords hidden until tapped.
- Generator: QR (text, link, Wi-Fi, contact, email, phone) plus a wide range of barcodes; PNG and SVG; colours with a contrast warning; minimum print size advice.
- Error correction: automatic with manual override (QR, Aztec, PDF417). Logo in the middle for QR only, at most about 20–25 % of the width with clear space round it.
- The generator reads its own output back (also shrunk, blurred, low contrast) and rates it Reliable / Risky / Won't scan.
- Light, dark and automatic theme.

## Layout
| Path | What it is |
|---|---|
| `src/` | `index.html` (template), `main.js` (page), `reader-worker.js` (zxing-cpp in a worker) |
| `build.mjs` | `npm ci && npm run build` writes the single file `dist/barquill-v<version>.html` |
| `android/` | WebView app; bridge `window.BarquillAndroid`; page served by `WebViewAssetLoader`; no INTERNET permission |
| `tests/fixtures/` | Test sheet of 14 codes and the script that makes it |
| `tests/ui/check.mjs` | Photos, live scanning with a simulated camera, themes, no network; run on every build |
| `tests/smoke/android.sh` | Runs the app on an emulator with a simulated camera |

## Gotchas
- `zxing-wasm` downloads its engine from a CDN unless `wasmBinary` is given. Always pass it; the page's CSP blocks all network access anyway.
- `applicationId` `io.github.noelchan127.barquill.cameratest` is temporary. The final ID and signing key can never change once real builds exist.
- Every live code needs two matching reads: blurred PDF417 can decode to garbage that passes its checks (about 2 in 127 on distorted images, and seen on a real phone). In photos, PDF417 is re-read at other sizes and marked unsure without a match.
- Camera choice: `facingMode: environment` gives the ultra-wide (no torch or zoom) on the Galaxy S24 Ultra, so `openCamera()` picks the lowest-numbered back camera. The torch button switches to that camera if the current one has no torch. The user's own choice is remembered by label (`bq-camera`).
- Test builds show the CI run number as the build; the version stays the same.
- UPC-A reads as EAN-13 with a leading zero; `add()` in `main.js` turns it back.
- "Copy report" must never include the contents of scanned codes.
