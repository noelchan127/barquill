// Builds every copy of the page from src/: the single file, the Android and Windows copies, and the web version.
import fs from 'node:fs';
import zlib from 'node:zlib';
import { build } from 'esbuild';

const VERSION = JSON.parse(fs.readFileSync('package.json', 'utf8')).version;
const BUILD = process.env.GITHUB_RUN_NUMBER || 'local'; // tells test builds apart without changing the version
const common = { bundle: true, minify: true, write: false, format: 'iife', charset: 'utf8', target: ['chrome107', 'firefox115', 'safari16.4'], define: { __APP_VERSION__: JSON.stringify(VERSION), __BUILD__: JSON.stringify(BUILD) }, legalComments: 'none' };
const bundle = async (file) => (await build({ ...common, entryPoints: [file] })).outputFiles[0].text;
const safeScript = (s) => s.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
const html = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const read = (f) => fs.readFileSync(f, 'utf8');

// No network sources at all: the page cannot load or send anything. The Android copy may talk to its own shell, and the
// web version to its own address (for working offline).
const csp = (connect, more = '') => `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; worker-src blob:${more ? " 'self'" : ''}; style-src 'unsafe-inline'; img-src data: blob:${more ? " 'self'" : ''}; media-src blob: mediastream:; connect-src ${connect}; base-uri 'none'; form-action 'none'${more}">`;
const parts = {
  VERSION, BUILD, ICON: Buffer.from(read('assets/icon.svg')).toString('base64'), MARK: read('assets/mark.svg').replace(/^<svg[^>]*>|<\/svg>$/g, ''),
  APACHE_LIC: html(read('web/LICENSE-Apache-2.0.txt')), ZXW_LIC: html(read('node_modules/zxing-wasm/LICENSE')), ZINT_LIC: html(read('web/LICENSE-zint.txt')),
  WORKER: safeScript(await bundle('src/reader-worker.js')), WASM: zlib.gzipSync(fs.readFileSync('node_modules/zxing-wasm/dist/full/zxing_full.wasm'), { level: 9 }).toString('base64'), APP: safeScript(await bundle('src/main.js')),
};
const page = (o) => read('src/index.html').replace(/__([A-Z_]+?)__/g, (all, k) => ({ CSP_META: '', HEAD_EXTRA: '', EXTRA_LICENSES: '', ...o }[k] ?? parts[k] ?? all));
// The Android libraries all have the Apache licence, whose text the page already shows for the engine.
const androidLibraries = '<details><summary>Android libraries (Apache 2.0)</summary><p class="small">AndroidX (Activity, Core, WebKit, Lifecycle and the libraries they use) and CameraX, copyright The Android Open Source Project. Guava ListenableFuture, copyright The Guava Authors. Kotlin standard library and coroutines, copyright JetBrains s.r.o. and contributors. JSpecify annotations, copyright The JSpecify Authors. All under the Apache License 2.0, shown in full above.</p></details>';
const rust = fs.existsSync('desktop/THIRD_PARTY_LICENSES.md') ? `<details><summary>Tauri and other Rust libraries (Windows app)</summary><pre>${html(read('desktop/THIRD_PARTY_LICENSES.md')).replace(/&amp;quot;/g, '&quot;')}</pre></details>` : '';

fs.rmSync('dist', { recursive: true, force: true }); for (const d of ['android', 'tauri', 'pages']) fs.mkdirSync('dist/' + d, { recursive: true });
const single = page({ CSP_META: csp("'none'") });
fs.writeFileSync(`dist/barquill-v${VERSION}.html`, single);
fs.writeFileSync('dist/android/index.html', page({ CSP_META: csp("'self'"), EXTRA_LICENSES: androidLibraries }));
fs.writeFileSync('dist/tauri/index.html', page({ EXTRA_LICENSES: rust })); // its rules are in desktop/tauri.conf.json
fs.writeFileSync('dist/pages/index.html', page({ CSP_META: csp("'self'", "; manifest-src 'self'"), HEAD_EXTRA: '<link rel="manifest" href="manifest.webmanifest">\n<link rel="apple-touch-icon" href="icon-192.png">\n<script>if("serviceWorker"in navigator)addEventListener("load",()=>navigator.serviceWorker.register("sw.js"))</script>' }));
fs.writeFileSync('dist/pages/sw.js', read('web/sw.js').replaceAll('__VERSION__', `${VERSION}-${BUILD}`));
for (const f of ['manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png']) fs.copyFileSync('web/' + f, 'dist/pages/' + f);
fs.writeFileSync('dist/pages/.nojekyll', '');
console.log(`Barquill ${VERSION} (build ${BUILD}): ${(single.length / 1048576).toFixed(2)} MB per page`);
