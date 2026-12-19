# Barquill: notes for AI agents

Read this first, whichever AI tool you are. `CLAUDE.md` and `GEMINI.md` only point here. Keep it up to date, strictly technical and safe for a public repo: it will be made public at the first release.

## Working with the owner
- The owner reviews results, not code. Make the changes, test them, push them and report back in plain language; don't ask him to run commands, edit files, merge or tag.
- Commit as `Noel Chan <noelchan127@users.noreply.github.com>`, plus any attribution trailer your tool requires.
- Never release, or make the repo public, until the owner explicitly says so. Don't change the version for ordinary changes.

## What it is
Fully offline QR code and barcode reader and generator: Windows (Tauri), Android (WebView shell) and web, from one page. GPL-3.0-or-later. **Stage: test builds; nothing released.** The WebView's own camera access proved too limited (two of four back cameras, no zoom, slow start on a Galaxy S24 Ultra), so Android uses CameraX; reading stays in the page's worker.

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
| `src/index.html`, `main.js` | The page and its four screens: Scan, Create, History, Settings; theme, settings, pictures pasted, dropped or shared |
| `src/scan.js`, `result.js` | Live camera (browser or Android shell), pictures, result card; one code shown in full |
| `src/reader-worker.js`, `looks.js`, `straighten.js`, `verify.js`, `bars.js` | zxing-cpp in a worker: reading options, turning the picture so that tilted bars are upright, checking barcodes against the picture, making codes |
| `src/content.js`, `payload.js` | What a scanned text is; the opposite: form fields to text, check digits |
| `src/create-view.js`, `draw.js` | Create screen, scan verdict; drawing as PNG and SVG |
| `src/store.js`, `history-view.js`, `xlsx.js` | Saved codes (IndexedDB), backup; History screen; spreadsheet export |
| `src/ui.js` | Small helpers and everything asked of the Android or Windows shell |
| `assets/make-icon.py` | Makes every icon |
| `build.mjs` | `npm ci && npm run build` writes the single file `dist/barquill-v<version>.html`, and the copies for Android, Windows (`dist/tauri`) and the web (`dist/pages`, not published yet) |
| `android/` | WebView app; `NativeCamera.java` (CameraX picture behind the see-through page, lenses, torch, focus; the page fetches brightness-only frames from `/camera/frame`); bridge `window.BarquillAndroid`; page served by `WebViewAssetLoader`; no INTERNET permission |
| `desktop/` | Tauri app: `save_file`, `set_theme`, `open_url` (http, https, mailto, tel, sms only); its CSP is in `tauri.conf.json` |
| `tests/fixtures/` | Test sheet of 14 codes and the script that makes it |
| `tests/ui/check.mjs` | Scanning, history, creating, themes, no network; run on every build |
| `tests/smoke/` | `android.sh` on an emulator with a simulated camera; `windows.mjs` on the portable and installed app |

## Before the first release (only when the owner asks for it)
- Android: final `applicationId` `io.github.noelchan127.barquill` (`android/app/build.gradle`, `tests/smoke/android.sh`); `app_name` "Barquill" instead of "Barquill test"; drop the run number from `versionCode`/`versionName`.
- Android signing: permanent release key in GitHub Secrets, with a backup for the owner, instead of the cached test key in `build.yml`. Neither the ID nor the key can ever change afterwards.
- The final app installs beside the test app: tell the owner to back up in the test app and restore in the final one.
- Android About: licence notices for AndroidX, CameraX and Guava (Apache-2.0). Leave the app itself out of `desktop/THIRD_PARTY_LICENSES.md` and regenerate it.
- Release workflow (version from `package.json`, release notes), with HTML, Android and Windows files; web version on GitHub Pages.
- Check the web and HTML versions in Safari and Firefox.
- README: remove "nothing has been released yet", add download and install notes (Windows needs Edge WebView2 and may warn about an unknown publisher).
- Make the repo public, then: Dependabot alerts and security updates, secret scanning with push protection, private vulnerability reporting, a ruleset protecting `main`, topics.

## Gotchas
- The Windows app has no test-only code: `build.yml` builds a second copy with WebView2's debugging port open (window setting `additionalBrowserArgs`) for the smoke test, and checks that the shipped one starts and has no such port.
- `saveFile()` resolves once saving is done; on Android `window.__saved` reports it, so a cancelled save is not added to the history.
- `refill()` in `create-view.js` reopens a saved code in its own form only if that gives the same content back; contacts and events must match exactly.
- `NativeCamera.keep()` makes a new array per frame on purpose: the WebView reads the served one later, on its own thread, so reusing arrays could mix two frames. Don't change it without a measured problem.
- If the engine fails with a `WebAssembly.RuntimeError`, `brokeDown()` in `scan.js` starts a fresh worker.
- The scan verdict's limits (`TESTS` in `create-view.js`) were measured: every clean code type must be "Reliable", and codes weakened by a logo or colours must not be. Re-measure after changing them.
- A logo over 18 % of the width leaves short links under 30 % of their error correction (unused, `extra.UEC`), which is called risky.
- IndexedDB writes call `commit()`; without it the last change was lost when the app closed straight away.
- The portable and the installed Windows app share one history (`%LOCALAPPDATA%\io.github.noelchan127.barquill`).
- Theme "Same as this device" must pass `null` to `set_theme`: a forced window theme also changes what the page sees as the system theme.
- The engine reads 1D codes and PDF417 along rows only, and `tryRotate` (90° turns) doubles or triples the time. `LOOKS` in `scan.js` therefore alternates upright, sideways and straightened looks (`barAngles` finds the bars' direction). Without it PDF417 is missed from about 8° of tilt.
- A slanted row can leave a barcode through its side, so half an EAN-13 passes as a UPC-E, bars and all. `slanted()` rejects such reads; the straightened look then reads the code properly. `tests/looks.test.mjs` guards this.
- Code 39 is read as `Code39Std` only: the Code 32 and extended readings change ordinary labels.
- Photos over 24 megapixels are opened at a reduced size through an `<img>`; `createImageBitmap` on a 200-megapixel one takes over 700 MB.
- `#toast` moves into the open `<dialog>`, which otherwise covers it.
- `zxing-wasm` downloads its engine from a CDN unless `wasmBinary` is given. Always pass it; the page's CSP blocks all network access anyway.
- `applicationId` `io.github.noelchan127.barquill.cameratest` is temporary. The final ID and signing key can never change once real builds exist.
- Every live code needs two matching reads. Damaged PDF417 can be "corrected" into garbage (seen on a real phone); `pdfAgrees()` in `verify.js` uses the engine's unused error correction (`extra.UEC`): under 0.1 is dropped, under 0.3 needs 4 matching reads (in photos: a match at another size, or it is marked unsure). QR, Data Matrix, Aztec and Micro QR gave no wrong reads in the same test, so they are not checked.
- Android lenses: telephoto lenses are reached by zooming the main logical camera; the phone decides when to switch lens. `findLenses()` builds the buttons from the zoom range, the physical cameras and separately listed back cameras.
- The Android copy of the page is `dist/android/index.html`; it differs only in `connect-src 'self'`, for `/camera/frame`.
- A partly visible ITF barcode decodes as a shorter one (seen on a real phone). `minLineCount: 4` stops most of it and other false 1D reads; ITF that is not 14 digits with a valid check digit needs 4 matching reads and is marked unsure.
- Android zoom: discs in the bottom row when upright, on the right when sideways (`#lenses`, the lit one shows the exact zoom) plus pinch; there is no slider (the web version keeps one).
- `Handover.java` passes results to the phone's own apps by intent, only on a tap and without permissions. Only http/https links can be opened. `MainActivity` serves pictures shared to the app from `/opened/<n>`.
- Test fixtures use made-up data only (example.com, 0491 570 156/157 reserved for fiction).
- Blur makes the engine guess wrong characters that still pass a barcode's own check, repeatedly (seen on a real phone). `src/bars.js` draws the bars the text should have (EAN, UPC, Code 39, Code 93, Code 128, Codabar, ITF; checked against zint in `tests/bars.test.mjs`) and `src/verify.js` fits them to the picture, allowing for blur and curved packs. A mismatch is dropped; Code 128 drawn in an unusual way counts as unknown and needs 4 matching reads. ITF also needs clear ends. Don't loosen the limits without measuring. The engine gives UPC-E in its long form.
- Matching reads may be up to 10 s apart; 3 s made PDF417 get missed.
- Web and Windows camera choice: `facingMode: environment` gives the ultra-wide (no torch or zoom) on the Galaxy S24 Ultra, so `openCamera()` picks the lowest-numbered back camera. The torch button switches to that camera if the current one has no torch. The user's own choice is remembered by label (`bq-camera`).
- Test builds show the CI run number as the build; the version stays the same.
- UPC-A reads as EAN-13 with a leading zero; `add()` in `main.js` turns it back.
- "Copy problem report" must never include the contents of scanned codes.
