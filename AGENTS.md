# Barquill: notes for AI agents

Read this first, whichever AI tool you are. `CLAUDE.md` and `GEMINI.md` only point here. Keep it up to date, strictly technical and safe for a public repo, with no personal details.

## Working with the owner
- The owner reviews results, not code. Make the changes, test them, push them and report back in plain language; don't ask him to run commands, edit files, merge or tag.
- Commit as `Noel Chan <noelchan127@users.noreply.github.com>`, plus any attribution trailer your tool requires.
- Never release until the owner explicitly says so. The version changes only as part of a release.

## What it is
Fully offline QR code and barcode reader and generator: Windows (Tauri), Android (WebView shell) and web, from one page. GPL-3.0-or-later. The WebView's own camera access proved too limited (two of four back cameras, no zoom, slow start on a Galaxy S24 Ultra), so Android uses CameraX; reading stays in the page's worker.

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
| `src/confirm.js` | When a code seen live counts as read: matching looks, once per showing |
| `src/reader-worker.js`, `looks.js`, `straighten.js`, `verify.js`, `bars.js` | zxing-cpp in a worker: reading options, turning the picture so that tilted bars are upright, checking barcodes against the picture, making codes |
| `src/content.js`, `payload.js` | What a scanned text is; the opposite: form fields to text, check digits |
| `src/create-view.js`, `draw.js` | Create screen, scan verdict; drawing as PNG and SVG |
| `src/store.js`, `history-view.js`, `xlsx.js` | Saved codes (IndexedDB), backup; History screen; spreadsheet export |
| `src/ui.js` | Small helpers and everything asked of the Android or Windows shell |
| `assets/make-icon.py` | Makes every icon |
| `build.mjs` | `npm ci && npm run build` writes the single file `dist/barquill-v<version>.html`, and the copies for Android, Windows (`dist/tauri`) and the web (`dist/pages`) |
| `android/` | WebView app; `NativeCamera.java` (CameraX picture behind the see-through page, lenses, torch, focus; the page fetches brightness-only frames from `/camera/frame`); bridge `window.BarquillAndroid`; page served by `WebViewAssetLoader`; no INTERNET permission |
| `desktop/` | Tauri app: `save_file`, `set_theme`, `open_url` (http, https, mailto, tel, sms only); its CSP is in `tauri.conf.json` |
| `tests/*.test.mjs` | Quick checks without a browser: contents, forms, history, drawn bars, reading; `review.test.mjs` holds faults found in reviews |
| `tests/fixtures/` | Test sheet of 14 codes and the script that makes it, everyday codes, blurred barcodes, a HEIC photo |
| `tests/ui/check.mjs` | Scanning, history, creating, themes, no network; run on every build |
| `tests/ui/browsers.mjs`, `web-update.mjs` | The HTML file and web version in Firefox and WebKit; updating the web version |
| `tests/smoke/` | `android.sh` on an emulator with a simulated camera; `windows.mjs` on the portable and installed app |

## Releasing (only when the owner asks for it)
1. Version in `package.json` (and `package-lock.json`, `desktop/Cargo.toml`, `desktop/Cargo.lock`); `.github/release-notes.md` (only what changed since the last release, without earlier versions); README if features changed; regenerate `desktop/THIRD_PARTY_LICENSES.md` if its libraries changed (the app itself stays out of it).
2. Push to `main` and wait for the build and its tests.
3. Run the **Build** workflow on `main` with `release` ticked and the same version. It makes the tag, the release and the web version on GitHub Pages.
- Links in the app and on the owner's home page point to `/releases/latest`, so they need no change.

## Pending
Remove an item once it is done.
- **HEIC on a real phone:** so far tested only on the emulator (shared, and chosen in the photo picker).

## Never change
- The Android `applicationId` `io.github.noelchan127.barquill` and the signing key (repository secret `ANDROID_SIGNING_KEY`: `<password>:<keystore in base64>`, alias `barquill`; the owner keeps a backup). Installed copies could not update otherwise.
- The web version's folder `/barquill/`, the storage names (`barquill` database, `bq-` settings) and the Windows identifier `io.github.noelchan127.barquill`: people's history is stored under them. The web version shares its origin with the owner's other apps, so caches and settings keep their own prefix.

## Gotchas
- The Windows app has no test-only code: `build.yml` builds a second copy with WebView2's debugging port open (window setting `additionalBrowserArgs`) for the smoke test, and checks that the shipped one starts and has no such port.
- `saveFile()` resolves once saving is done; on Android `window.__saved` reports it, so a cancelled save is not added to the history.
- `refill()` in `create-view.js` reopens a saved code in its own form only if that gives the same content back; contacts and events must match exactly.
- `NativeCamera.keep()` makes a new array per frame on purpose: the WebView reads the served one later, on its own thread, so reusing arrays could mix two frames. Don't change it without a measured problem.
- If the engine fails with a `WebAssembly.RuntimeError`, `brokeDown()` in `scan.js` starts a fresh worker.
- The scan verdict's limits (`TESTS` in `create-view.js`) were measured: every clean code type must be "Reliable", and codes weakened by a logo or colours must not be. Re-measure after changing them.
- A logo over 18 % of the width leaves short links under 30 % of their error correction (unused, `extra.UEC`), which is called risky.
- Browsers may drop the IndexedDB connection while the page is open (Safari in the background): `database()` opens it again and repeats the step. Before, everything scanned after that was lost. Steps start at once, so nothing waits if the app is closed; only after a failure do they wait for the ones before them, or a deleted code comes back. The reason of a failure is known at `onabort`, not yet at `onerror`. What could not be saved is `owed` and saved later.
- Saving a made code again is not a scan: `times` stays, and `scans()` leaves out the making itself.
- `NativeCamera` drops the last picture on `pause()` and serves none older than a second (the app may have been in the background), or a code from before is shown on coming back to Scan. `close()` must not unbind the camera: CameraX shares it with a new screen.
- IndexedDB writes call `commit()`; without it the last change was lost when the app closed straight away.
- The portable and the installed Windows app share one history (`%LOCALAPPDATA%\io.github.noelchan127.barquill`).
- Theme "Same as this device" must pass `null` to `set_theme`: a forced window theme also changes what the page sees as the system theme.
- The engine reads 1D codes and PDF417 along rows only, and `tryRotate` (90° turns) doubles or triples the time. `LOOKS` in `scan.js` therefore alternates upright, sideways and straightened looks (`barAngles` finds the bars' direction). Without it PDF417 is missed from about 8° of tilt. `barAngles()` weighs all eight neighbours (Scharr); with four it was 2–6° off in sharp pictures. `straightened()` leaves 1° of slant on purpose: exactly upright, bars of 2 pixels or less are missed on every line alike (760 of 1,008 test pictures read before, 874 now).
- A slanted row can leave a barcode through its side, so half an EAN-13 passes as a UPC-E, bars and all. `slanted()` rejects such reads; the straightened look then reads the code properly. `tests/looks.test.mjs` guards this.
- Code 39 is read as `Code39Std` only: the Code 32 and extended readings change ordinary labels.
- Photos over 24 megapixels are opened at a reduced size through an `<img>`; `createImageBitmap` on a 200-megapixel one takes over 700 MB.
- `#toast` moves into the open `<dialog>`, which otherwise covers it.
- `zxing-wasm` downloads its engine from a CDN unless `wasmBinary` is given. Always pass it; the page's CSP blocks all network access anyway.
- Every live code needs two matching reads. Damaged PDF417 can be "corrected" into garbage (seen on a real phone); `pdfAgrees()` in `verify.js` uses the engine's unused error correction (`extra.UEC`): under 0.1 is dropped, under 0.3 needs 4 matching reads (in photos: a match at another size, or it is marked unsure). QR, Data Matrix, Aztec and Micro QR gave no wrong reads in the same test, so they are not checked.
- Android lenses: telephoto lenses are reached by zooming the main logical camera; the phone decides when to switch lens. `findLenses()` builds the buttons from the zoom range, the physical cameras and separately listed back cameras.
- The Android copy of the page is `dist/android/index.html`; it differs only in `connect-src 'self'`, for `/camera/frame`.
- A partly visible ITF barcode decodes as a shorter one (seen on a real phone). `minLineCount: 4` stops most of it and other false 1D reads; ITF that is not 14 digits with a valid check digit needs 4 matching reads and is marked unsure.
- Android zoom: discs in the bottom row when upright, on the right when sideways (`#lenses`, the lit one shows the exact zoom) plus pinch; there is no slider (the web version keeps one).
- `Handover.java` passes results to the phone's own apps by intent, only on a tap and without permissions. Only http/https links can be opened. `MainActivity` serves pictures shared to the app from `/opened/<n>`.
- Test fixtures use made-up data only (example.com, 0491 570 156/157 reserved for fiction).
- Blur makes the engine guess wrong characters that still pass a barcode's own check, repeatedly (seen on a real phone). `src/bars.js` draws the bars the text should have (EAN, UPC, Code 39, Code 93, Code 128, Codabar, ITF; checked against zint in `tests/bars.test.mjs`) and `src/verify.js` fits them to the picture, allowing for blur and curved packs. A mismatch is dropped; a Code 128 that does not fit is `doubtful`, as it may be drawn in an unusual way: it needs 4 matching reads and is marked unsure; live, the mark goes as soon as a look bears the code out (`confirm.js`), on the card and in History, also if the card was closed meanwhile. `unknown` means that the kind cannot be compared. `code128()` tries the shortest form first (`shortest()`, the same as zint), then the standard's own rules (`standard()`, as BWIPP and JsBarcode draw), both with the shift sign for control characters, then rarer ways; measured on 5,174 simulated pictures, right barcodes confirmed went from 87 % to 96 % with no more wrong digits let through. ITF also needs clear ends. A fit that is `clear()` ends the search early; a lower margin there let more wrong digits through. So did preferring any fit that passes over one with a higher mean (13 instead of 11 of 9,290, for 25 more right ones of 4,645), so `best` goes by the mean alone. Patterns with far more or fewer bars than the picture (`edges()`, the most of three heights, as glare may cross one) are not tried, which saves a third of the time. GS1-128 is compared with what its bars hold (FNC1, no brackets, `inBars()`); compared with the bracketed text it always failed and took 10 times as long. Don't loosen the limits without measuring. The model needs a nearly unblurred version (`SOFT[0]`): without it sharp, close-up barcodes (over 5 pixels a bar) are refused. The engine gives UPC-E in its long form; `narrowUpcE()` turns it back into the eight printed digits, also in histories and backups from before (`clean()`).
- Once a live code has counted, a later look that does not bear it out must not undo that (`added` in `confirm.js`), or it counts twice.
- Photos in which nothing was found are read once more enlarged, up to 3 times (codes under 1.5 pixels a square). `minLineCount` grows with it; no false codes in 126 pictures without one, and barcodes that the check did not pass are marked unsure.
- Matching reads may be up to 10 s apart; 3 s made PDF417 get missed.
- Web and Windows camera choice: `facingMode: environment` gives the ultra-wide (no torch or zoom) on the Galaxy S24 Ultra, so `openCamera()` picks the lowest-numbered back camera. The torch button switches to that camera if the current one has no torch. The user's own choice is remembered by label (`bq-camera`).
- On a computer (`computer` in `scan.js`) the Scan screen starts on `#desk` (open, paste, scan the screen); the webcam runs only after `#webcam`, and `#stopWebcam` (hidden on phones) turns it off and brings `#desk` back. Without it there was no way back. The Windows app always counts as a computer, even on a touch screen. A refused or failed webcam on a computer does not retry by itself. `startCamera()` checks `turn` after every wait, or leaving or stopping while it starts left `state.running` on. If the engine fails, `state.failed` keeps `#desk` from hiding the message, `html.failed` hides the camera buttons and pictures pasted or dropped are answered with a message. A webcam that ends (unplugged, taken) is reported (`lost()`). The button says "Back" when no picture is running. Escape closes the card, then stops the webcam. `html.computer` lets the camera buttons wrap in narrow windows and keeps them off the card in short ones. `tests/ui/check.mjs` (2b–2g) and `tests/smoke/windows.mjs` guard these.
- History: All chooses or unchooses only the codes shown; choices hidden by a filter stay and are counted. A note being typed is saved before the details are redrawn (WebKit does not blur on a button tap). Holding the right mouse button does not start choosing.
- Create saves the code that was on screen when saving began (`remember(x)`), as the Save dialog can stay open while the form changes. Redrawing the form keeps keyboard focus.
- Contacts that were not vCards already (MECARD) are saved with every field by `vcard()` in `ui.js`. File names use the local date (`today()`). Pictures pasted or dropped close any open dialog first. Android's `/opened/` answers 404 itself.
- `tests/ui/check.mjs` (2h–2k) and `tests/review.test.mjs` guard these. Narrow-window checks open a page without `isMobile`, or it counts as a phone.
- Android build tools: Gradle in `android/gradle/wrapper` (version, checksum, and the wrapper files that go with it) and the Android Gradle Plugin in `android/build.gradle` go together; each plugin version has a lowest Gradle version. AndroidX Core asks for a recent `compileSdk`; that does not change how the app behaves, `targetSdk` does.
- CameraX is at 1.5: from 1.6 it runs on a new camera engine (CameraPipe), so that update needs a try on a real phone (lenses, zoom, torch), not only the emulator.
- The Gradle wrapper also tells GitHub's CodeQL scan which Gradle to use; without it the scan picked one too old for the Android plugin and could not see the libraries.
- Workflow tools not made by GitHub are fixed to a commit with the version in a comment, which Dependabot updates.
- Builds show the CI run number next to the version in Settings.
- The checks look at one colour channel, so the worker first turns pictures to grey (`grey()`, weighed as the engine does); red on white was refused before.
- The Android signing key is a file and variables only inside the build step of `build.yml`, not for the whole job.
- UPC-A reads as EAN-13 with a leading zero; `found()` in `scan.js` turns it back.
- "Copy problem report" must never include the contents of scanned codes.
- QR codes with anything beyond plain ASCII are made with `eci=UTF-8`. Left alone, the engine picks Latin-1, Windows-1252 or Shift JIS, which ZBar, OpenCV and WeChat's reader got wrong; with it all of them read every sample. The other square codes get it only beyond Latin-1, which is their standard set and keeps them smaller. The scan verdict cannot see this, as the app's own engine reads either.
- Safari has no canvas `filter`, so `soften()` in `create-view.js` does the blur of the scan verdict there.
- Several windows of the web version share one database: `history.wrote` tells the others over a `BroadcastChannel`, which then `reload()`. `read()` joins codes that two windows saved separately. Open details follow (`refresh()`); a note is saved only if it was typed in that window.
- `geo:0,0?q=…` is an address or a pin (`latitude,longitude(name)`), not a place in the Atlantic.
- GS1: the engine gives and takes it with brackets, `(01)…(10)…`, and `gs1` among its options makes it real GS1 (`GS1_TYPES`; not PDF417 or Micro QR). History entries keep `gs1`; it is undefined for those saved up to 1.1.0. `looksGs1()` ticks the box in Create by itself only for a full (00), (01) or (02) number, as "(03) 5550 0000" is a phone number. The scan verdict then asks for a GS1 code back.
- Photos: the worker answers twice (`part: true` after the quick first pass), as the full-size pass takes most of the time. Only PDF417 waits for the end. Pictures are read one after the other (`queue`). Tests must wait for a message that ends in "found".
- Taps on the result card do not count for `SETTLE` ms after another code took the top place, so that a tap never opens the wrong link.
- HEIC: the WebView cannot open it. `MainActivity` turns it into JPEG with `ImageDecoder` (Android 9 on) for the photo picker and for shared pictures, going by how the file begins if the other app does not give its type.
