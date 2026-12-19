#!/bin/bash
# Installs the app on an emulator with a simulated camera and checks that live scanning runs.
set -e
APK="$1"; PKG=$(echo io.github.noelchan127.barquill.cameratest); mkdir -p results
adb install -r "$APK"
adb shell pm grant $PKG android.permission.CAMERA
adb logcat -c
adb shell am start -W -n $PKG/io.github.noelchan127.barquill.MainActivity
ok=
for i in $(seq 1 24); do
  sleep 5
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 || true
  adb shell cat /sdcard/ui.xml > results/ui.xml 2>/dev/null || true
  if grep -q 'looks per second' results/ui.xml; then ok=1; break; fi
done
adb exec-out screencap -p > results/android.png
adb logcat -d > results/logcat.txt
grep -o 'Picture [^"]*looks per second[^"]*' results/ui.xml | head -1 || true
grep -E 'FATAL EXCEPTION|chromium.*(Uncaught|Error)' results/logcat.txt | head -20 || true
[ -n "$ok" ] || { echo "::error::Live scanning did not start"; grep -o 'text="[^"]*"' results/ui.xml | head -30; exit 1; }
echo "ok: live scanning runs in the Android app"
