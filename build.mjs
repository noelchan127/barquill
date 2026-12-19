// Builds the single-file page used by every edition: dist/barquill-v<version>.html
import fs from 'node:fs';
import zlib from 'node:zlib';
import { build } from 'esbuild';

const VERSION = JSON.parse(fs.readFileSync('package.json', 'utf8')).version;
const BUILD = process.env.GITHUB_RUN_NUMBER || 'local'; // tells test builds apart without changing the version
const common = { bundle: true, minify: true, write: false, format: 'iife', charset: 'utf8', target: ['chrome100', 'firefox115', 'safari16.4'], define: { __APP_VERSION__: JSON.stringify(VERSION), __BUILD__: JSON.stringify(BUILD) }, legalComments: 'none' };
const bundle = async (file) => (await build({ ...common, entryPoints: [file] })).outputFiles[0].text;
const safeScript = (s) => s.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');

// No network sources at all: the page cannot load or send anything.
const CSP = "default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; worker-src blob:; style-src 'unsafe-inline'; img-src data: blob:; media-src blob: mediastream:; connect-src 'none'; base-uri 'none'; form-action 'none'";
const parts = {
  __CSP__: CSP, __VERSION__: VERSION, __BUILD__: BUILD,
  __WORKER__: safeScript(await bundle('src/reader-worker.js')),
  __WASM__: zlib.gzipSync(fs.readFileSync('node_modules/zxing-wasm/dist/reader/zxing_reader.wasm'), { level: 9 }).toString('base64'),
  __APP__: safeScript(await bundle('src/main.js')),
};
const html = fs.readFileSync('src/index.html', 'utf8').replace(/__(CSP|VERSION|BUILD|WORKER|WASM|APP)__/g, (m) => parts[m]);
fs.rmSync('dist', { recursive: true, force: true }); fs.mkdirSync('dist');
fs.writeFileSync(`dist/barquill-v${VERSION}.html`, html);
// The Android app fetches camera pictures from its own shell, so that copy may talk to its own (made-up) address.
fs.mkdirSync('dist/android'); fs.writeFileSync('dist/android/index.html', html.replace("connect-src 'none'", "connect-src 'self'"));
console.log(`dist/barquill-v${VERSION}.html ${(html.length / 1048576).toFixed(2)} MB`);
