# Barquill

A QR code and barcode reader and generator that works entirely on your own device. Nothing you scan or create is uploaded, and no internet connection is needed.

**[Open the web version](https://noelchan127.github.io/barquill/)** · **[Download for Windows, Android or as a single HTML file](../../releases/latest)**

![Making a QR code with a logo in the middle, rated Reliable after a scan check](docs/screenshots/create.png)

| Scanning on a phone | History (dark mode) | Making a barcode |
|---|---|---|
| ![A QR code on a menu outlined in green, with its full link shown before opening](docs/screenshots/scan.png) | ![Scanned codes grouped by day, with stars and notes](docs/screenshots/history-dark.png) | ![An EAN-13 barcode with its check digit added](docs/screenshots/barcode.png) |

<sub>The screenshots use made-up codes.</sub>

## Scan

- With the camera, from photos (also HEIC on Android 9 or later) and screenshots, or from a picture shared by another app; several codes at once
- QR, Micro QR, rMQR, Data Matrix, Aztec, PDF417, EAN, UPC, Code 128, Code 39, Code 93, Codabar, ITF, DataBar and more, at any angle
- Barcodes are checked a second time against the picture, to avoid showing a wrong number; one that may be misread is marked
- Recognises links, Wi-Fi, contacts, calendar events, email, phone numbers, messages and locations. The full link is always shown, and nothing opens by itself
- On Android: every back camera, zoom, torch and tap to focus
- On a computer: paste or drop a picture, scan the screen, or switch the webcam on and off

## History

- Kept on the device only, and can be switched off
- Search, filters, stars and notes; copy, share or make a code again; delete with undo
- Export to a spreadsheet; back up to a file and restore

## Create

- Links, text, Wi-Fi, contacts, email, phone, messages, events and locations as QR, Micro QR, rMQR, Data Matrix, Aztec or PDF417
- Barcodes: EAN-13, EAN-8, UPC-A, UPC-E, Code 128, Code 39, Code 93, Codabar, ITF-14 and ITF, with check digits worked out
- GS1 codes for cartons, medicines and freight, as GS1-128, Data Matrix, QR, rMQR or Aztec
- Logo in the middle, colours, and automatic or chosen error correction
- Every code is scanned back, also small, blurred, dim and tilted, and rated Reliable, Risky or Won't scan
- Saves as PNG, or SVG for print, with advice on the smallest size to print

## Editions

| Edition | Get it | Notes |
|---|---|---|
| Android | `…android.apk` from [Releases](../../releases/latest) | Android 8 or later. Best for scanning: uses all back cameras |
| Windows installer | `…windows-setup.exe` from [Releases](../../releases/latest) | Windows 10 / 11, with a Start menu entry |
| Windows portable | `…windows-portable.exe` from [Releases](../../releases/latest) | Runs without installing. Needs Microsoft Edge WebView2, included with Windows 10 / 11 |
| Web | [noelchan127.github.io/barquill](https://noelchan127.github.io/barquill/) | Works offline after the first visit; can be added to the home screen. Use this on iPhone, iPad, Mac or Linux |
| Single HTML file | `…html` from [Releases](../../releases/latest) | One file to keep; open it in a browser on a computer |

The Windows app is not code-signed, so Windows may show "Windows protected your PC" the first time: choose **More info → Run anyway**.

Each edition keeps its own history. Use **Settings → Back up** and **Restore** to move it to another edition or device.

## Privacy

Barquill makes no network connections. The page enforces this with a Content Security Policy, and the Android app has no internet permission. The web version only downloads itself, so that it can start offline. Links you choose to open, and the links in Settings, open in your browser. Backups and exported spreadsheets are plain files and include any Wi-Fi passwords.

## Building

GitHub Actions builds and tests every edition on each push to `main` (`.github/workflows/build.yml`); the files are attached to the workflow run. Running the **Build** workflow by hand with *release* ticked and the version from `package.json` publishes a release and updates the web version.

| Folder | What | Build |
|---|---|---|
| `src/`, `build.mjs`, `web/` | The page | `npm ci && npm run build` → `dist/` |
| `desktop/` | Windows app ([Tauri](https://tauri.app/)) | `cd desktop && npm ci && npx tauri build --bundles nsis` (after the page) |
| `android/` | Android app (WebView and CameraX) | Copy `dist/android/index.html` to `android/app/src/main/assets/`, then `./gradlew assembleRelease` in `android/` |

`AGENTS.md` describes how the parts fit together.

## Licence

Copyright © 2026 Noel Chan. Barquill is free software under the GNU General Public License, version 3 or (at your option) any later version. See [LICENSE](LICENSE). It includes other open-source software, mainly [ZXing-C++](https://github.com/zxing-cpp/zxing-cpp) and [Zint](https://github.com/zint/zint); see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

QR Code is a registered trademark of DENSO WAVE INCORPORATED.
