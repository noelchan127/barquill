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

### v1.2.0

**New**
- **GS1 codes** (cartons, medicines, freight) can be made as GS1-128, Data Matrix, QR, rMQR or Aztec, with check digits and dates checked. "Make this code" keeps a scanned GS1 code as GS1.
- **HEIC photos on Android** ("High efficiency" pictures) can be scanned, chosen or shared. Needs Android 9 or later.
- Phones show number keys for barcodes that hold only numbers.

**Scanning**
- Large photos show the first codes much sooner, while the rest is still being read.
- The second check of barcodes takes about half the time or less, and now also works for most GS1 barcodes, which were slow to scan before.
- Taps on a result are ignored for half a second after another code takes its place, so the wrong link is not opened.
- UPC-E barcodes show the 8 digits printed on the pack, also in saved history.
- The same code twice in one picture counts once, and several pictures are read one after the other.
- Location codes that hold only an address or a pin open at the right place, and place names keep a plus sign.
- Calendar events no longer show a reminder's text as their details.
- On Android, one camera that the phone does not describe no longer stops the others.

**Create**
- QR codes with accents, curly quotes, ° and other symbols are read correctly by other scanners too. Other square codes do the same for symbols such as € and Chinese characters.
- Phone numbers with letters, and email addresses typed as a link, are pointed out instead of giving a wrong code.
- In Safari (iPhone, iPad, Mac) the scan check now really tests a blurred picture.
- File names keep accents. SVG files with a round logo suit more print programs.

**History and other**
- The web version stays in step when open in several windows.
- Longer messages stay on screen longer.
- On Windows, a second Save window can no longer be opened behind the first.

### v1.1.0

**Scanning on a computer (Windows and web)**
- A **Stop webcam** button goes back to Open a picture, Paste and Scan the screen. Before, there was no way back once the webcam was on. **Escape** closes the result, then turns off the webcam.
- An unplugged or refused webcam is reported, with **Try again** and **Back**, and is not retried by itself.
- The camera buttons fit narrow and short windows, and stay clear of the result.
- The zoom level is easier to read over white paper. On a Mac, the paste hints say ⌘V.
- If the scanner cannot start, the message is shown and pasted or dropped pictures are answered.

**History**
- **All** chooses the codes on screen, and says how many chosen codes a filter hides. Clearing history also ends choosing.
- A note being typed is kept when you tap Star. Holding the right mouse button no longer starts choosing.

**Create**
- Saving a code always records the code you saved, even if the form changes while the Save dialog is open.
- Ticking All day or changing Wi-Fi security keeps your place in the form.

**Other**
- Contacts in the compact (MECARD) format are saved as a contact file with every field: company, job title, website, address, birthday and note.
- Backup and spreadsheet files are named with today's local date.
- Pictures shared, pasted or dropped while a pop-up is open close it first.
- Updated Tauri, which runs the Windows app.

### v1.0.0

First release.
