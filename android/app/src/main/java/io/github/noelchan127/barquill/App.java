/* Barquill. Copyright (C) 2026 Noel Chan. GNU GPL v3 or later; see LICENSE. */
package io.github.noelchan127.barquill;

import android.app.Application;

import androidx.annotation.NonNull;
import androidx.camera.camera2.Camera2Config;
import androidx.camera.core.CameraSelector;
import androidx.camera.core.CameraXConfig;

/** Only the back cameras are looked up, which makes the first picture come sooner. */
public class App extends Application implements CameraXConfig.Provider {
    @NonNull
    @Override
    public CameraXConfig getCameraXConfig() {
        return CameraXConfig.Builder.fromConfig(Camera2Config.defaultConfig())
                .setAvailableCamerasLimiter(CameraSelector.DEFAULT_BACK_CAMERA)
                .build();
    }
}
