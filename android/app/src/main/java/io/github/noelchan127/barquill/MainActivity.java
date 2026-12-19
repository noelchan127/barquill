/*
 * Barquill — Android app shell.
 * Copyright (C) 2026 Noel Chan. GNU GPL v3 or later; see LICENSE.
 *
 * Shows the page (bundled in assets) in a WebView and puts the camera picture behind it, and gives it the photo picker, the clipboard and
 * system bars that match its theme. The app has no INTERNET permission.
 */
package io.github.noelchan127.barquill;

import android.Manifest;
import android.content.ClipData;
import android.content.res.Configuration;
import android.content.ClipboardManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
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

import androidx.activity.ComponentActivity;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.PickVisualMediaRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.camera.view.PreviewView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewClientCompat;

import java.io.ByteArrayInputStream;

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

    private final ActivityResultLauncher<String> askCamera = registerForActivityResult(
            new ActivityResultContracts.RequestPermission(), granted -> { if (granted) camera.start(); else camera.denied(); });

    // Android's own photo picker: the app only ever sees the photos picked, so it needs no storage permission.
    private final ActivityResultLauncher<PickVisualMediaRequest> pickPhotos = registerForActivityResult(
            new ActivityResultContracts.PickMultipleVisualMedia(20), uris -> {
                if (photoCallback != null) photoCallback.onReceiveValue(uris.toArray(new Uri[0]));
                photoCallback = null;
            });

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        openedAt = android.os.SystemClock.elapsedRealtime();
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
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
        camera = new NativeCamera(this, picture, () -> web.evaluateJavascript("window.__cameraChanged && window.__cameraChanged()", null));
        if (camera.allowed()) camera.start(); else askCamera.launch(Manifest.permission.CAMERA);
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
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
                .addPathHandler("/camera/", path -> camera.serveFrame()).build();
        web.setWebViewClient(new WebViewClientCompat() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if (HOST.equals(u.getHost())) return loader.shouldInterceptRequest(u);
                if ("blob".equals(u.getScheme()) || "data".equals(u.getScheme())) return null;
                // Anything else would be the network: refuse it.
                return new WebResourceResponse("text/plain", "utf-8", 403, "Offline", null, new ByteArrayInputStream(new byte[0]));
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
                pickPhotos.launch(new PickVisualMediaRequest.Builder().setMediaType(ActivityResultContracts.PickVisualMedia.ImageOnly.INSTANCE).build());
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "BarquillAndroid");
        web.loadUrl(START_URL);
    }

    private static FrameLayout.LayoutParams place(int left, int top, int width, int height) {
        FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(width, height);
        p.leftMargin = left; p.topMargin = top;
        return p;
    }

    @Override
    public void onConfigurationChanged(Configuration c) { super.onConfigurationChanged(c); picture.post(camera::rotated); }

    @Override
    protected void onPause() { super.onPause(); web.onPause(); }

    @Override
    protected void onResume() { super.onResume(); web.onResume(); }

    @Override
    protected void onDestroy() {
        root.removeView(web);
        web.destroy();
        camera.close();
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
            runOnUiThread(() -> { if (camera.allowed()) camera.start(); else askCamera.launch(Manifest.permission.CAMERA); });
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
        public void copy(String text) {
            runOnUiThread(() -> ((ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("Barquill", text)));
        }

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
