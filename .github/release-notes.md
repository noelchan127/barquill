Barquill is a QR code and barcode reader and generator that works entirely on your own device. Nothing you scan or create is uploaded, and no internet connection is needed.

**Scan** with the camera or from photos, at any angle, with a second check that avoids wrong barcode numbers. **History** stays on your device, with search, notes, spreadsheet export and backup. **Create** QR codes with a logo, 2D codes and 10 kinds of barcode, each tested to see whether it really scans.

### Downloads

| File | For |
|---|---|
| **Web version** | No download: [noelchan127.github.io/barquill](https://noelchan127.github.io/barquill/). Works offline after the first visit. Use this on iPhone, iPad, Mac or Linux. |
| `…android.apk` | Android 8 or later. Your phone may ask you to allow installing apps from your browser or file manager. |
| `…windows-setup.exe` | Windows 10 / 11 installer, with a Start menu entry. |
| `…windows-portable.exe` | Windows without installing. Needs Microsoft Edge WebView2, which Windows 10 / 11 normally include. |
| `…html` | One file that works in a browser on a computer, with no installation and no internet. |
| `…android-play.aab` | Android App Bundle for Google Play. Not installable directly. |

The Windows app is not code-signed, so Windows may show "Windows protected your PC" the first time: choose **More info → Run anyway**.

### New in v1.3.0

**Scanning**
- Many GS1 and Code 128 barcodes (cartons, parcels, medicines, stock labels) that were slow to scan are now read quickly.
- Tilted barcodes are found more reliably, especially small ones and those in sharp pictures.
- Tiny codes in small pictures and screenshots can be read: if nothing is found, the picture is enlarged and tried again.
- Coloured barcodes, such as red on white, are no longer refused.
- A Code 128 barcode or damaged PDF417 code that may be misread is now marked, from photos and the live camera. With the camera, the mark goes once a clearer look confirms the code.
- The live camera no longer sometimes counts one scan twice.
- With several pictures, the same code counts once, and pictures that cannot be opened are mentioned.
- Location codes with a pin show the name of the place without its coordinates in front.
- Short product numbers are no longer called book numbers, and DataBar, Telepen and film codes have proper names.

**History**
- Codes are still saved after the browser drops its storage connection, which can happen in Safari. Before, everything scanned after that was lost when the page was closed.
- If the device is full, codes that could not be saved are saved once there is room.
- A code that was just deleted is saved again if you scan it again straight away.
- Saving a code you made no longer counts as a scan.

**Create**
- SVG files of barcodes with hidden control characters open properly.

**Android**
- Coming back to Scan no longer brings up a code from before.
- Back works the first time after leaving History while choosing codes.
- Copying a very large selection no longer risks closing the app, and suggests exporting instead.
- Temporary copies of photos are cleared when the app starts.
- The app is about 190 KB smaller.

**Windows and web**
- The camera list is easier to read in the light theme.

**Updated components**
- AndroidX Core 1.16.0 → 1.20.0
- Build tools: Android Gradle Plugin 8.13.2 → 9.5.3, and Gradle 9.9.4
