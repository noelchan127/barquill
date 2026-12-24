/*
 * Barquill — Android app shell.
 * Copyright (C) 2026 Noel Chan. GNU GPL v3 or later; see LICENSE.
 *
 * Shows the page (bundled in assets) in a WebView and puts the camera picture behind it. Gives the page the photo picker, saving and
 * sharing, the clipboard, pictures shared from other apps, and system bars that match its theme. No INTERNET permission.
 */
package io.github.noelchan127.barquill;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.ImageDecoder;
import android.net.Uri;
import android.os.Build;
import android.hardware.display.DisplayManager;
import android.os.Bundle;
import android.os.PersistableBundle;
import android.util.Base64;
import android.view.HapticFeedbackConstants;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.Toast;

import androidx.activity.ComponentActivity;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.PickVisualMediaRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.camera.view.PreviewView;
import androidx.core.content.FileProvider;
import androidx.core.content.IntentCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewClientCompat;

import org.json.JSONArray;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;

public class MainActivity extends ComponentActivity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + HOST + "/assets/index.html";

    /** When this screen was opened. (Android may have started the app's process long before, so that is no measure.) */
    static long openedAt;

    private WebView web;
    private FrameLayout root;
    private ValueCallback<Uri[]> photoCallback;
    private PreviewView picture;
    private NativeCamera camera;

    private boolean asking;
    private long askedAt;
    private final ActivityResultLauncher<String> askCamera = registerForActivityResult(
            new ActivityResultContracts.RequestPermission(), granted -> {
                boolean first = asking && openedAt > askedAt - 1500;
                asking = false;
                if (granted) { camera.start(); return; }
                camera.denied();
                // Refused for good: Android answers at once without asking, so the only way left is the app's own settings.
                if (!first && android.os.SystemClock.elapsedRealtime() - askedAt < 400) {
                    say("Allow the camera under Permissions");
                    startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getPackageName(), null)));
                }
            });

    private void startCamera() {
        if (camera.allowed()) { camera.start(); return; }
        if (asking) return;
        asking = true;
        askedAt = android.os.SystemClock.elapsedRealtime();
        askCamera.launch(Manifest.permission.CAMERA);
    }

    // Android's own photo picker: the app only ever sees the photos picked, so it needs no storage permission.
    private final ActivityResultLauncher<PickVisualMediaRequest> pickPhotos = registerForActivityResult(
            new ActivityResultContracts.PickMultipleVisualMedia(20), this::picked);
    private final ActivityResultLauncher<PickVisualMediaRequest> pickPhoto = registerForActivityResult(
            new ActivityResultContracts.PickVisualMedia(), uri -> picked(uri == null ? new ArrayList<>() : List.of(uri)));
    // For restoring a backup.
    private final ActivityResultLauncher<String[]> pickDocument = registerForActivityResult(
            new ActivityResultContracts.OpenDocument(), uri -> picked(uri == null ? new ArrayList<>() : List.of(uri)));

    private void picked(List<Uri> uris) {
        ValueCallback<Uri[]> answer = photoCallback;
        photoCallback = null;
        if (answer == null) return;
        boolean convert = false;
        for (Uri u : uris) convert |= isHeic(u);
        if (!convert) { answer.onReceiveValue(uris.toArray(new Uri[0])); return; }
        say("Opening the photo…");
        // Takes a moment for large photos, so not on the thread that draws the screen.
        new Thread(() -> {
            File dir = new File(getCacheDir(), "converted");
            tidy();
            long batch = System.nanoTime();
            dir.mkdirs();
            Uri[] out = new Uri[uris.size()];
            for (int i = 0; i < out.length; i++) {
                out[i] = uris.get(i);
                byte[] jpeg = isHeic(out[i]) ? jpegOf(out[i]) : null;
                if (jpeg == null) continue; // the page then says that it cannot open it
                File f = new File(dir, batch + "-" + i + ".jpg");
                try (FileOutputStream to = new FileOutputStream(f)) {
                    to.write(jpeg);
                    out[i] = FileProvider.getUriForFile(this, getPackageName() + ".files", f);
                } catch (Exception ignored) { }
            }
            runOnUiThread(() -> { if (!isDestroyed()) answer.onReceiveValue(out); });
        }).start();
    }

    /** Copies made for reading or sharing are not kept. Newer ones may still be in use. */
    private void tidy() {
        for (String name : new String[]{"converted", "shared"}) {
            File[] old = new File(getCacheDir(), name).listFiles();
            if (old != null) for (File f : old) if (f.lastModified() < System.currentTimeMillis() - 600000) f.delete();
        }
    }

    // "High efficiency" photos (HEIC), which Android can open but the WebView cannot. They reach the page as JPEG.
    private boolean isHeic(Uri u) {
        if (Build.VERSION.SDK_INT < 28) return false;
        try {
            String type = getContentResolver().getType(u);
            if (type != null && type.startsWith("image/") && !type.equals("image/*")) return type.startsWith("image/hei");
            // Some apps do not say what they share: look at how the file begins ("....ftypheic" and the like).
            try (InputStream in = getContentResolver().openInputStream(u)) {
                byte[] start = new byte[12];
                int n = 0;
                for (int k; in != null && n < 12 && (k = in.read(start, n, 12 - n)) > 0; ) n += k;
                return n == 12 && new String(start, 4, 8, java.nio.charset.StandardCharsets.US_ASCII).matches("ftyp(hei[cxms]|hev[cxms]|mif1|msf1)");
            }
        } catch (Exception e) { return false; }
    }

    /** The picture as JPEG, turned upright and at most 24 megapixels (as the page would use it); null if it cannot be opened. */
    @androidx.annotation.RequiresApi(28)
    private byte[] jpegOf(Uri u) {
        Bitmap b = null;
        try {
            b = ImageDecoder.decodeBitmap(ImageDecoder.createSource(getContentResolver(), u), (decoder, about, source) -> {
                decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
                double k = Math.sqrt(24e6 / ((double) about.getSize().getWidth() * about.getSize().getHeight()));
                if (k < 1) decoder.setTargetSize(Math.max(1, (int) (about.getSize().getWidth() * k)), Math.max(1, (int) (about.getSize().getHeight() * k)));
            });
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            b.compress(Bitmap.CompressFormat.JPEG, 95, out);
            b.recycle();
            return out.toByteArray();
        } catch (Exception | OutOfMemoryError e) {
            if (b != null) b.recycle();
            return null;
        }
    }

    // Saving: Android's own "Save to" screen, where the user picks the folder and name.
    private byte[] toSave;
    private final ActivityResultLauncher<Intent> saveAs = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(), this::saveTo);

    private void saveTo(ActivityResult result) {
        Uri to = result.getData() == null ? null : result.getData().getData();
        byte[] bytes = toSave;
        toSave = null;
        if (result.getResultCode() != RESULT_OK || to == null || bytes == null) { saved(false); return; }
        try (OutputStream out = getContentResolver().openOutputStream(to, "wt")) {
            out.write(bytes);
        } catch (Exception e) { say("Could not save: " + e.getMessage()); saved(false); return; }
        say("Saved");
        saved(true);
    }

    /** Tells the page how saving went, so that a cancelled save does not count. */
    private void saved(boolean ok) { runOnUiThread(() -> { if (!isDestroyed()) web.evaluateJavascript("window.__saved && window.__saved(" + ok + ")", null); }); }

    private void say(String text) { runOnUiThread(() -> Toast.makeText(this, text, Toast.LENGTH_SHORT).show()); }

    private static String safeName(String name) { return name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_"); }

    // Pictures shared to the app, waiting for the page to collect them.
    private final List<Uri> opened = new ArrayList<>();
    private int collected;

    private void takeShared(Intent i) {
        if (i == null) return;
        synchronized (opened) {
            if (Intent.ACTION_SEND.equals(i.getAction())) {
                Uri u = IntentCompat.getParcelableExtra(i, Intent.EXTRA_STREAM, Uri.class);
                if (u != null) opened.add(u);
            } else if (Intent.ACTION_SEND_MULTIPLE.equals(i.getAction())) {
                ArrayList<Uri> all = IntentCompat.getParcelableArrayListExtra(i, Intent.EXTRA_STREAM, Uri.class);
                if (all != null) opened.addAll(all.subList(0, Math.min(all.size(), 20)));
            }
        }
    }

    private WebResourceResponse serveOpened(String path) {
        try {
            Uri u;
            synchronized (opened) { u = opened.get(Integer.parseInt(path)); }
            // Only content the sharing app offers, never a path into this app's own files.
            if (u == null || !"content".equals(u.getScheme())) return notFound();
            byte[] jpeg = isHeic(u) ? jpegOf(u) : null;
            if (jpeg != null) return new WebResourceResponse("image/jpeg", null, new ByteArrayInputStream(jpeg));
            String type = getContentResolver().getType(u);
            InputStream in = getContentResolver().openInputStream(u);
            return in == null ? notFound() : new WebResourceResponse(type == null ? "application/octet-stream" : type, null, in);
        } catch (Exception e) { return notFound(); }
    }
    // An answer of its own, so the WebView does not try the address elsewhere.
    private static WebResourceResponse notFound() {
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, new java.io.ByteArrayInputStream(new byte[0]));
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        takeShared(intent);
        web.evaluateJavascript("window.__opened && window.__opened()", null);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        openedAt = android.os.SystemClock.elapsedRealtime();
        if (savedInstanceState == null) takeShared(getIntent());
        new Thread(this::tidy).start();
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        root = new FrameLayout(this);
        web = new WebView(this);
        // The picture sits behind the page, which leaves its camera area see-through. It starts before the page is
        // loaded, in the place it had last time.
        picture = new PreviewView(this);
        picture.setImplementationMode(PreviewView.ImplementationMode.COMPATIBLE);
        picture.setScaleType(PreviewView.ScaleType.FILL_CENTER);
        String[] r = getPreferences(MODE_PRIVATE).getString("picture", "0,0,-1,-1").split(",");
        root.addView(picture, place(Integer.parseInt(r[0]), Integer.parseInt(r[1]), Integer.parseInt(r[2]), Integer.parseInt(r[3])));
        web.setBackgroundColor(Color.TRANSPARENT);
        camera = new NativeCamera(this, picture, () -> {
            if (isDestroyed()) return;
            if (camera.running()) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            web.evaluateJavascript("window.__cameraChanged && window.__cameraChanged()", null);
        });
        startCamera();
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            // The on-screen keyboard takes its space from the page too; otherwise it would cover the box being typed in.
            int keyboard = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom;
            v.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, keyboard));
            return WindowInsetsCompat.CONSUMED;
        });

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setSupportZoom(false);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);

        WebViewAssetLoader loader = new WebViewAssetLoader.Builder().setDomain(HOST)
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .addPathHandler("/camera/", path -> camera.serveFrame())
                .addPathHandler("/opened/", this::serveOpened).build();
        web.setWebViewClient(new WebViewClientCompat() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if (HOST.equals(u.getHost())) return loader.shouldInterceptRequest(u);
                if ("blob".equals(u.getScheme()) || "data".equals(u.getScheme())) return null;
                // Anything else would be the network: refuse it.
                return new WebResourceResponse("text/plain", "utf-8", 403, "Offline", null, new ByteArrayInputStream(new byte[0]));
            }

            /** Android may end the page when memory runs out; start again instead of closing the app. Saved codes are kept. */
            @Override
            public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
                recreate();
                return true;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !HOST.equals(request.getUrl().getHost());
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (photoCallback != null) photoCallback.onReceiveValue(null);
                photoCallback = callback;
                PickVisualMediaRequest images = new PickVisualMediaRequest.Builder().setMediaType(ActivityResultContracts.PickVisualMedia.ImageOnly.INSTANCE).build();
                try {
                    if (String.join(",", params.getAcceptTypes()).contains("json")) pickDocument.launch(new String[]{"application/json", "text/*", "application/octet-stream"});
                    else if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) pickPhotos.launch(images);
                    else pickPhoto.launch(images);
                } catch (ActivityNotFoundException e) { say("No app on this phone can pick files"); picked(new ArrayList<>()); }
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "BarquillAndroid");
        web.loadUrl(START_URL);
        // Back closes what is open on the page first, then returns to the Scan screen, then leaves the app.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                web.evaluateJavascript("window.__back ? window.__back() : ''", r -> { if (!"\"1\"".equals(r)) moveTaskToBack(true); });
            }
        });
    }

    private static FrameLayout.LayoutParams place(int left, int top, int width, int height) {
        FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(width, height);
        p.leftMargin = left; p.topMargin = top;
        return p;
    }

    @Override
    public void onConfigurationChanged(Configuration c) { super.onConfigurationChanged(c); picture.post(camera::rotated); }

    // Turning the phone from one side straight to the other changes no configuration, so the display is watched as well.
    private final DisplayManager.DisplayListener turned = new DisplayManager.DisplayListener() {
        @Override public void onDisplayAdded(int id) { }
        @Override public void onDisplayRemoved(int id) { }
        @Override public void onDisplayChanged(int id) { camera.rotated(); }
    };

    @Override
    protected void onStart() { super.onStart(); getSystemService(DisplayManager.class).registerDisplayListener(turned, null); }

    @Override
    protected void onStop() { super.onStop(); getSystemService(DisplayManager.class).unregisterDisplayListener(turned); }

    @Override
    protected void onPause() { super.onPause(); web.onPause(); }

    @Override
    protected void onResume() { super.onResume(); web.onResume(); camera.allowedAfterAll(); }

    @Override
    protected void onDestroy() {
        camera.close(); // first: it lets go of a request that waits for a picture
        root.removeView(web);
        web.destroy();
        super.onDestroy();
    }

    /** What the page can ask the app to do (window.BarquillAndroid). */
    private class Bridge {
        @JavascriptInterface
        public void act(String json) { runOnUiThread(() -> Handover.act(MainActivity.this, json)); }

        @JavascriptInterface
        public int sinceStart() { return (int) (android.os.SystemClock.elapsedRealtime() - openedAt); }

        @JavascriptInterface
        public String cameraState() { return camera.state(); }

        @JavascriptInterface
        public void startCamera() {
            runOnUiThread(MainActivity.this::startCamera);
        }

        @JavascriptInterface
        public void pauseCamera() { runOnUiThread(camera::pause); }

        @JavascriptInterface
        public String takeOpened() {
            JSONArray a = new JSONArray();
            synchronized (opened) { for (; collected < opened.size(); collected++) a.put("/opened/" + collected); }
            return a.toString();
        }

        @JavascriptInterface
        public void saveFile(String base64, String name, String type) {
            byte[] bytes;
            try { bytes = Base64.decode(base64, Base64.DEFAULT); } catch (IllegalArgumentException e) { say("Could not save"); saved(false); return; }
            runOnUiThread(() -> {
                toSave = bytes;
                try {
                    saveAs.launch(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(type).putExtra(Intent.EXTRA_TITLE, safeName(name)));
                } catch (ActivityNotFoundException e) { toSave = null; say("No app on this phone can save files"); saved(false); }
            });
        }

        @JavascriptInterface
        public void shareFile(String base64, String name, String type) {
            try {
                File dir = new File(getCacheDir(), "shared");
                File[] old = dir.listFiles();
                if (old != null) for (File f : old) f.delete();
                dir.mkdirs();
                File f = new File(dir, safeName(name));
                try (FileOutputStream out = new FileOutputStream(f)) { out.write(Base64.decode(base64, Base64.DEFAULT)); }
                Uri u = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".files", f);
                Intent i = new Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                i.setClipData(ClipData.newRawUri(null, u)); // lets the share sheet show the picture
                runOnUiThread(() -> startActivity(Intent.createChooser(i, null)));
            } catch (Exception e) { say("Could not share: " + e.getMessage()); }
        }

        @JavascriptInterface
        public void shareText(String text) {
            runOnUiThread(() -> startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), null)));
        }

        /** Where the page shows the camera picture, in screen pixels. */
        @JavascriptInterface
        public void setCameraRect(int left, int top, int width, int height) {
            runOnUiThread(() -> {
                picture.setLayoutParams(place(left, top, width, height));
                getPreferences(MODE_PRIVATE).edit().putString("picture", left + "," + top + "," + width + "," + height).apply();
            });
        }

        @JavascriptInterface
        public void torch(boolean on) { runOnUiThread(() -> camera.torch(on)); }

        @JavascriptInterface
        public void zoom(float ratio) { runOnUiThread(() -> camera.zoom(ratio)); }

        @JavascriptInterface
        public void lens(String label) { runOnUiThread(() -> camera.chooseLens(label)); }

        @JavascriptInterface
        public void focus(float x, float y) { runOnUiThread(() -> camera.focus(x, y)); }

        @JavascriptInterface
        public void copy(String text, boolean secret) {
            ClipData clip = ClipData.newPlainText("Barquill", text);
            if (secret) { // a password or key: Android then leaves it out of the preview it shows on copying
                PersistableBundle extras = new PersistableBundle();
                extras.putBoolean("android.content.extra.IS_SENSITIVE", true);
                clip.getDescription().setExtras(extras);
            }
            runOnUiThread(() -> {
                try { ((ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).setPrimaryClip(clip); }
                catch (RuntimeException e) { say("Could not copy that"); } // too large for Android to pass on
            });
        }

        @JavascriptInterface
        public boolean canJoinWifi() { return Build.VERSION.SDK_INT >= 30; }

        @JavascriptInterface
        public void haptic(String kind) {
            int scan = Build.VERSION.SDK_INT >= 30 ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.LONG_PRESS;
            runOnUiThread(() -> web.performHapticFeedback("scan".equals(kind) ? scan : HapticFeedbackConstants.KEYBOARD_TAP));
        }

        @JavascriptInterface
        public String device() {
            return Build.MANUFACTURER + " " + Build.MODEL + ", Android " + Build.VERSION.RELEASE;
        }

        @JavascriptInterface
        public void setBarsDark(boolean dark, String color) {
            runOnUiThread(() -> {
                try { root.setBackgroundColor(Color.parseColor(color)); } catch (Exception ignored) { }
                WindowInsetsControllerCompat c = WindowCompat.getInsetsController(getWindow(), root);
                c.setAppearanceLightStatusBars(!dark);
                c.setAppearanceLightNavigationBars(!dark);
            });
        }
    }
}
