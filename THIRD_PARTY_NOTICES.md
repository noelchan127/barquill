# Third-party notices

Barquill is licensed under the GNU GPL v3 or later (see [LICENSE](LICENSE)). It includes the following open-source software. The licence texts are also shown in each edition under Settings, About.

## All editions (the page)

| Component | Licence | Notes |
|---|---|---|
| [ZXing-C++](https://github.com/zxing-cpp/zxing-cpp) | [Apache-2.0](web/LICENSE-Apache-2.0.txt) | Reads codes, and draws them together with Zint |
| [Zint](https://github.com/zint/zint) (libzint) | [BSD-3-Clause](web/LICENSE-zint.txt) | Draws codes |
| [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) | MIT | WebAssembly build of both |

## Windows app

| Component | Licence |
|---|---|
| [Tauri](https://tauri.app/) and its plugins | MIT or Apache-2.0 |
| Other Rust libraries | Full list with licence texts in [desktop/THIRD_PARTY_LICENSES.md](desktop/THIRD_PARTY_LICENSES.md) (installed with the app) |

The app uses Microsoft Edge WebView2, which is part of Windows 10 and 11 and is not distributed with this app. If it is missing, the installer downloads it from Microsoft.

## Android app

| Component | Licence |
|---|---|
| [AndroidX](https://developer.android.com/jetpack/androidx) (Activity, Core, WebKit, Lifecycle and the libraries they use) and [CameraX](https://developer.android.com/media/camera/camerax) | Apache-2.0 |
| [Guava](https://github.com/google/guava) ListenableFuture | Apache-2.0 |
| [Kotlin](https://kotlinlang.org/) standard library and coroutines | Apache-2.0 |
| [JSpecify](https://jspecify.dev/) annotations | Apache-2.0 |
