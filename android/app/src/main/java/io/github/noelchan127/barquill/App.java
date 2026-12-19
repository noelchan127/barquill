/* Barquill. Copyright (C) 2026 Noel Chan. GNU GPL v3 or later; see LICENSE. */
package io.github.noelchan127.barquill;

import android.app.Application;
import android.content.pm.PackageManager;

import androidx.annotation.NonNull;
import androidx.camera.camera2.Camera2Config;
import androidx.camera.core.CameraSelector;
import androidx.camera.core.CameraXConfig;

/** Where there is a back camera, only those are looked up, which makes the first picture come sooner. */
public class App extends Application implements CameraXConfig.Provider {
    @NonNull
    @Override
    public CameraXConfig getCameraXConfig() {
        CameraXConfig.Builder b = CameraXConfig.Builder.fromConfig(Camera2Config.defaultConfig());
        if (getPackageManager().hasSystemFeature(PackageManager.FEATURE_CAMERA)) b.setAvailableCamerasLimiter(CameraSelector.DEFAULT_BACK_CAMERA);
        return b.build();
    }
}
