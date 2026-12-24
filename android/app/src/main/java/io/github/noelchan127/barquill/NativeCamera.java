/* Barquill. Copyright (C) 2026 Noel Chan. GNU GPL v3 or later; see LICENSE. */
package io.github.noelchan127.barquill;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Context;
import android.content.pm.PackageManager;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.os.Build;
import android.os.SystemClock;
import android.util.Size;
import android.util.SizeF;
import android.webkit.WebResourceResponse;

import androidx.activity.ComponentActivity;
import androidx.annotation.OptIn;
import androidx.camera.camera2.interop.Camera2CameraInfo;
import androidx.camera.camera2.interop.ExperimentalCamera2Interop;
import androidx.camera.core.Camera;
import androidx.camera.core.CameraInfo;
import androidx.camera.core.CameraSelector;
import androidx.camera.core.FocusMeteringAction;
import androidx.camera.core.ImageAnalysis;
import androidx.camera.core.ImageProxy;
import androidx.camera.core.Preview;
import androidx.camera.core.TorchState;
import androidx.camera.core.ZoomState;
import androidx.camera.core.resolutionselector.AspectRatioStrategy;
import androidx.camera.core.resolutionselector.ResolutionSelector;
import androidx.camera.core.resolutionselector.ResolutionStrategy;
import androidx.camera.lifecycle.ProcessCameraProvider;
import androidx.camera.view.PreviewView;
import androidx.core.content.ContextCompat;

import com.google.common.util.concurrent.ListenableFuture;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * The phone's camera through CameraX: picture (shown behind the page), torch, focus and lenses. Phones reach their
 * telephoto lenses by zooming the main back camera, which a WebView's own camera access does not offer.
 * The page fetches the newest picture from /camera/frame and reads the codes in it.
 */
@OptIn(markerClass = ExperimentalCamera2Interop.class)
final class NativeCamera {
    /** One button: a zoom level on one camera. */
    private static final class Lens {
        final String cameraId; final float zoom; final double factor;
        Lens(String cameraId, float zoom, double factor) { this.cameraId = cameraId; this.zoom = zoom; this.factor = factor; }
        String label() { return (factor < 0.95 ? String.format(Locale.US, "%.1f", factor) : String.valueOf(Math.round(factor))) + "×"; }
    }

    private final ComponentActivity activity;
    private final PreviewView view;
    private final Runnable changed;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final Object frameLock = new Object();

    private ProcessCameraProvider provider;
    private Camera camera;
    private Preview preview;
    private ImageAnalysis analysis;
    private String mainId, currentId;
    private final List<Lens> lenses = new ArrayList<>();
    private String lens = "";
    private volatile boolean wanted = true;
    private boolean front;

    private byte[] frame;
    private int frameW, frameH, frameRotation;
    private long frameNumber, servedNumber, frameAt;

    private volatile String state = "starting", error = "", info = "";
    private volatile long firstPicture;
    private volatile String snapshot = "{\"state\":\"starting\"}";

    NativeCamera(ComponentActivity activity, PreviewView view, Runnable changed) {
        this.activity = activity; this.view = view; this.changed = changed;
    }

    boolean allowed() {
        return ContextCompat.checkSelfPermission(activity, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
    }

    void denied() { state = "denied"; publish(); }

    /** Back from the phone's settings, where the camera may have been allowed. */
    void allowedAfterAll() {
        if (!"denied".equals(state) || !allowed()) return;
        if (wanted) start(); else { state = "paused"; publish(); }
    }

    void start() {
        if (!allowed()) { denied(); return; }
        wanted = true;
        if (camera != null) return;
        state = "starting"; publish();
        ListenableFuture<ProcessCameraProvider> future = ProcessCameraProvider.getInstance(activity);
        future.addListener(() -> {
            try {
                provider = future.get();
                if (!wanted || camera != null || activity.isDestroyed()) return;
                if (lenses.isEmpty()) findLenses();
                bind(byLabel("1×")); // always opens on the main lens
            } catch (Exception e) { fail(e); }
        }, ContextCompat.getMainExecutor(activity));
    }

    /** Lets go of the camera while another screen is shown. */
    void pause() {
        wanted = false;
        if (provider != null) provider.unbindAll();
        camera = null; currentId = null;
        // Nothing more to wait for; and the last picture must not be read when the camera comes back, perhaps much later.
        synchronized (frameLock) { frame = null; servedNumber = frameNumber; frameLock.notifyAll(); }
        if (!"denied".equals(state) && !"error".equals(state)) state = "paused";
        publish();
    }

    private void fail(Exception e) {
        Throwable t = e.getCause() != null ? e.getCause() : e;
        error = t.getClass().getSimpleName() + ": " + t.getMessage();
        state = "error"; publish();
    }

    // ------------------------------------------------------------------ lenses
    /** How narrow a camera's view is: focal length against the size of its sensor. */
    private static double reach(CameraCharacteristics c) {
        float[] f = c.get(CameraCharacteristics.LENS_INFO_AVAILABLE_FOCAL_LENGTHS);
        SizeF s = c.get(CameraCharacteristics.SENSOR_INFO_PHYSICAL_SIZE);
        return f == null || f.length == 0 || s == null || s.getWidth() <= 0 ? 0 : f[0] / Math.hypot(s.getWidth(), s.getHeight());
    }

    /** Some phones list a camera that they then refuse to describe; that one is left out (0). */
    private static double reach(CameraManager manager, String id) {
        try { return reach(manager.getCameraCharacteristics(id)); } catch (Exception e) { return 0; }
    }

    private void findLenses() throws Exception {
        lenses.clear();
        CameraManager manager = (CameraManager) activity.getSystemService(Context.CAMERA_SERVICE);
        StringBuilder about = new StringBuilder();
        List<CameraInfo> main = CameraSelector.DEFAULT_BACK_CAMERA.filter(provider.getAvailableCameraInfos());
        front = main.isEmpty(); // some tablets and laptops
        if (front) main = CameraSelector.DEFAULT_FRONT_CAMERA.filter(provider.getAvailableCameraInfos());
        if (main.isEmpty()) throw new IllegalStateException("no camera");
        mainId = Camera2CameraInfo.from(main.get(0)).getCameraId();
        CameraCharacteristics mc = manager.getCameraCharacteristics(mainId);
        double mainReach = reach(mc);
        ZoomState z = main.get(0).getZoomState().getValue();
        float min = z == null ? 1 : z.getMinZoomRatio(), max = z == null ? 1 : z.getMaxZoomRatio();
        about.append(String.format(Locale.US, "main %s zoom %.1f-%.1f", mainId, min, max));

        TreeMap<Long, Lens> found = new TreeMap<>(); // by rounded factor, so no two buttons look the same
        found.put(10L, new Lens(mainId, 1, 1));
        if (min < 0.95) found.put(Math.round(min * 10d), new Lens(mainId, min, min));
        boolean telephoto = false;
        if (Build.VERSION.SDK_INT >= 28) {
            for (String id : mc.getPhysicalCameraIds()) {
                double k = mainReach > 0 ? reach(manager, id) / mainReach : 0;
                about.append(String.format(Locale.US, ", inside %s %.1fx", id, k));
                if (k >= 1.7 && Math.round(k) <= max) { telephoto = true; found.put(Math.round(k) * 10, new Lens(mainId, Math.round(k), Math.round(k))); }
            }
        }
        // Separate back cameras that the phone lists on their own (often the ultra-wide, good for close-ups).
        for (CameraInfo i : provider.getAvailableCameraInfos()) {
            String id = Camera2CameraInfo.from(i).getCameraId();
            if (id.equals(mainId) || i.getLensFacing() != CameraSelector.LENS_FACING_BACK) continue;
            double k = mainReach > 0 ? reach(manager, id) / mainReach : 0;
            about.append(String.format(Locale.US, ", separate %s %.1fx", id, k));
            if (k > 0.2 && k < 0.85 && min >= 0.95) found.put(Math.round(k * 10), new Lens(id, 1, k));
            else if (k >= 1.7 && !found.containsKey(Math.round(k) * 10)) { telephoto = true; found.put(Math.round(k) * 10, new Lens(id, 1, Math.round(k))); }
        }
        // Many phones do not say which lenses sit behind the zoom; offer the usual steps and let the phone choose the lens.
        if (!telephoto) for (int step : max >= 5 ? new int[]{3, 5} : new int[]{2}) if (step <= max) found.put(step * 10L, new Lens(mainId, step, step));
        lenses.addAll(found.values());
        info = about.toString();
    }

    private Lens byLabel(String label) {
        for (Lens l : lenses) if (l.label().equals(label)) return l;
        return null;
    }

    void chooseLens(String label) {
        Lens l = byLabel(label);
        if (l == null || provider == null) return;
        if (l.cameraId.equals(currentId) && camera != null) { lens = label; camera.getCameraControl().setZoomRatio(l.zoom); publish(); }
        else try { bind(l); } catch (Exception e) { fail(e); }
    }

    // ------------------------------------------------------------------ picture
    private void bind(Lens l) {
        CameraSelector selector = new CameraSelector.Builder().addCameraFilter(infos -> {
            for (CameraInfo i : infos) if (Camera2CameraInfo.from(i).getCameraId().equals(l.cameraId)) return Collections.singletonList(i);
            return Collections.emptyList();
        }).build();
        ResolutionSelector size = new ResolutionSelector.Builder()
                .setAspectRatioStrategy(AspectRatioStrategy.RATIO_16_9_FALLBACK_AUTO_STRATEGY)
                .setResolutionStrategy(new ResolutionStrategy(new Size(1920, 1080), ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER)).build();
        provider.unbindAll();
        preview = new Preview.Builder().setResolutionSelector(size).build();
        preview.setSurfaceProvider(view.getSurfaceProvider());
        analysis = new ImageAnalysis.Builder().setResolutionSelector(size)
                .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST).build();
        analysis.setAnalyzer(worker, this::keep);
        camera = provider.bindToLifecycle(activity, selector, preview, analysis);
        currentId = l.cameraId; lens = l.label();
        camera.getCameraControl().setZoomRatio(l.zoom);
        camera.getCameraInfo().getTorchState().removeObservers(activity);
        camera.getCameraInfo().getZoomState().removeObservers(activity);
        camera.getCameraInfo().getTorchState().observe(activity, t -> publish());
        camera.getCameraInfo().getZoomState().observe(activity, t -> publish());
        state = "running"; error = ""; publish();
    }

    /** Keeps the newest picture's brightness values; colour is not needed for reading codes. */
    private void keep(ImageProxy image) {
        try {
            int w = image.getWidth(), h = image.getHeight();
            ImageProxy.PlaneProxy p = image.getPlanes()[0];
            ByteBuffer b = p.getBuffer();
            int stride = p.getRowStride();
            byte[] out = new byte[w * h];
            if (stride == w) b.get(out, 0, Math.min(out.length, b.remaining()));
            else for (int y = 0; y < h; y++) { b.position(y * stride); b.get(out, y * w, w); }
            synchronized (frameLock) {
                if (!wanted) return; // paused while this one was being copied
                frameAt = SystemClock.elapsedRealtime();
                frame = out; frameW = w; frameH = h; frameRotation = image.getImageInfo().getRotationDegrees(); frameNumber++;
                frameLock.notifyAll();
            }
            if (firstPicture == 0) {
                firstPicture = SystemClock.elapsedRealtime() - MainActivity.openedAt;
                activity.runOnUiThread(this::publish);
            }
        } finally { image.close(); }
    }

    /** Answers the page's request for a picture it has not had yet; empty if none comes within a moment. */
    WebResourceResponse serveFrame() {
        byte[] data; int w, h, r;
        synchronized (frameLock) {
            if (frameNumber == servedNumber) try { frameLock.wait(300); } catch (InterruptedException ignored) { }
            // After the app was in the background the last picture may be from long before; it is not served.
            boolean fresh = frameNumber != servedNumber && frame != null && SystemClock.elapsedRealtime() - frameAt < 1000;
            data = fresh ? frame : new byte[0]; w = fresh ? frameW : 0; h = fresh ? frameH : 0; r = frameRotation;
            servedNumber = frameNumber;
        }
        Map<String, String> headers = new HashMap<>();
        headers.put("X-Width", String.valueOf(w)); headers.put("X-Height", String.valueOf(h)); headers.put("X-Rotation", String.valueOf(r));
        headers.put("Cache-Control", "no-store");
        return new WebResourceResponse("application/octet-stream", null, 200, "OK", headers, new ByteArrayInputStream(data));
    }

    @SuppressLint("NewApi")
    void rotated() {
        if (preview == null || view.getDisplay() == null) return;
        int r = view.getDisplay().getRotation();
        if (r == preview.getTargetRotation() && r == analysis.getTargetRotation()) return;
        preview.setTargetRotation(r); analysis.setTargetRotation(r);
    }

    // ------------------------------------------------------------------ controls
    void torch(boolean on) { if (camera != null) camera.getCameraControl().enableTorch(on); }

    void zoom(float ratio) { if (camera != null) camera.getCameraControl().setZoomRatio(ratio); }

    /** Focus on the spot tapped (in the picture view's own pixels). */
    void focus(float x, float y) {
        if (camera == null) return;
        camera.getCameraControl().startFocusAndMetering(new FocusMeteringAction.Builder(view.getMeteringPointFactory().createPoint(x, y)).build());
    }

    String state() { return snapshot; }

    boolean running() { return "running".equals(state); }

    private void publish() {
        try {
            JSONObject o = new JSONObject();
            o.put("state", state).put("error", error).put("info", info).put("firstPicture", firstPicture).put("lens", lens).put("front", front);
            JSONArray a = new JSONArray();
            for (Lens l : lenses) a.put(l.label());
            o.put("lenses", a);
            if (camera != null) {
                CameraInfo i = camera.getCameraInfo();
                Integer t = i.getTorchState().getValue();
                ZoomState z = i.getZoomState().getValue();
                o.put("torch", i.hasFlashUnit()).put("torchOn", t != null && t == TorchState.ON);
                if (z != null) o.put("zoom", z.getZoomRatio()).put("minZoom", z.getMinZoomRatio()).put("maxZoom", z.getMaxZoomRatio());
            }
            snapshot = o.toString();
        } catch (Exception ignored) { }
        changed.run();
    }

    /** The screen is gone. CameraX lets go of the camera by itself; doing it here could take it from a new screen, as they share it. */
    void close() {
        wanted = false;
        synchronized (frameLock) { frame = null; frameLock.notifyAll(); }
        worker.shutdown();
    }
}
