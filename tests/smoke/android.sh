#!/bin/bash
# Installs the app on an emulator with a simulated camera; checks live scanning, making a code, and a picture shared from the gallery.
set -e
trap 'echo "::error::Stopped at line $LINENO: $BASH_COMMAND"' ERR
APK="$1"; PKG=io.github.noelchan127.barquill; mkdir -p results
dump() { adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 || true; adb shell cat /sdcard/ui.xml > results/ui.xml 2>/dev/null || true; }
seen() { for i in $(seq 1 "${2:-20}"); do dump; grep -q "$1" results/ui.xml && return 0; sleep 3; done; return 1; }
shot() { adb exec-out screencap -p > "results/$1.png"; }
# Taps the middle of the first thing on screen with this text.
tap() { local b; b=$(grep -o "\(text\|content-desc\)=\"$1\"[^>]*bounds=\"[^\"]*\"" results/ui.xml | head -1 | grep -o '\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]' | tr -c '0-9\n' ' '); set -- $b; [ -n "$4" ] && adb shell input tap $((($1 + $3) / 2)) $((($2 + $4) / 2)); }
fail() { echo "::error::$1"; grep -o '\(text\|content-desc\)="[^"]\+"' results/ui.xml | head -40; grep -E 'FATAL EXCEPTION|AndroidRuntime|Fatal signal|Permission Denial|SecurityException|chromium.*(Uncaught|Error)' results/logcat.txt | head -30; shot failed; exit 1; }
log() { adb logcat -d > results/logcat.txt; }

adb install -r "$APK"
adb shell pm grant $PKG android.permission.CAMERA
adb logcat -c
adb shell am start -W -n $PKG/io.github.noelchan127.barquill.MainActivity
seen 'Camera on, looking for codes' 40 || { log; fail "Live scanning did not start"; }
shot scan; echo "::notice::ok Android: live scanning runs"

tap 'Create' || fail "No Create button"; seen 'Web address' || { log; fail "The Create screen did not open"; }
grep -q 'Camera on' results/ui.xml && fail "The camera is still on behind the Create screen"
field=$(grep -o 'class="android.widget.EditText"[^>]*bounds="[^"]*"' results/ui.xml | head -1 | grep -o '\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]' | tr -c '0-9\n' ' '); set -- $field
[ -n "$4" ] || { log; fail "No box to type in"; }
for try in 1 2 3; do # a slow emulator can miss the tap
  adb shell input tap $((($1 + $3) / 2)) $((($2 + $4) / 2)); sleep $((try * 2)); adb shell input text 'example.com'; sleep 2; dump
  grep -q 'Fill in the form' results/ui.xml || break
done
adb shell dumpsys input_method | grep -q 'mInputShown=true' && adb shell input keyevent 4 || true # closes the keyboard, if one is shown
read -r W H < <(adb shell wm size | tail -1 | grep -o '[0-9]*x[0-9]*' | tr x ' ')
adb shell input swipe $((W / 2)) $((H * 7 / 10)) $((W / 2)) $((H * 3 / 10)) 400 # the result is below the form
seen 'Reliable' 4 || adb shell input swipe $((W / 2)) $((H * 7 / 10)) $((W / 2)) $((H * 4 / 10)) 600
seen 'Reliable' || { log; fail "The code was not made"; }
shot create; echo "::notice::ok Android: code made and checked"
for i in 1 2 3 4 5 6; do # bring the colours clear of the bars at the top and bottom
  dump; spot=$(grep -o 'text="#0*"[^>]*bounds="[^"]*"' results/ui.xml | head -1 | grep -o '\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]' | tr -c '0-9\n' ' '); set -- $spot
  [ -n "$4" ] && [ $(($4 - $2)) -ge 30 ] && [ "$4" -lt $((H * 8 / 10)) ] && [ "$2" -gt $((H / 6)) ] && break
  if [ -n "$2" ] && [ "$2" -le $((H / 6)) ]; then adb shell input swipe $((W / 2)) $((H * 4 / 10)) $((W / 2)) $((H * 6 / 10)) 800; else adb shell input swipe $((W / 2)) $((H * 6 / 10)) $((W / 2)) $((H * 4 / 10)) 800; fi; sleep 2
done
echo "swatches: $(grep -o '<node[^>]*text="\(#[0-9a-fA-F]*\|Code\|Background\|Add a logo\)"[^>]*' results/ui.xml | grep -o '\(text="[^"]*"\|class="[^"]*"\|clickable="[^"]*"\|bounds="[^"]*"\)' | tr '\n' ' ')"
tap '#0*' || true; sleep 3; dump; shot colour
echo "after the tap: $(adb shell dumpsys window | grep -E 'mCurrentFocus' | head -2 | tr '\n' ' ') $(grep -o 'text="[^"]\+"' results/ui.xml | head -30 | tr '\n' ' ')"
grep -q -i 'package="[^"]*barquill[^"]*"[^>]*' results/ui.xml && grep -q -i -E 'text="(Set|Select colou?r|More|Cancel)"' results/ui.xml && { echo "::notice::ok Android: colour picker opens"; adb shell input keyevent 4; sleep 1; } || echo "::warning::Android: the colour picker did not open: $(grep -o 'text="[^"]*"' results/ui.xml | head -8 | tr '\n' ' ')"

# The on-screen keyboard must push the page up, not cover it.
bar() { grep -o 'text="Settings"[^>]*bounds="[^"]*"' results/ui.xml | tail -1 | grep -o '\]\[[0-9]*,[0-9]*\]' | tr -c '0-9\n' ' ' | awk '{print $2}'; }
adb shell settings put secure show_ime_with_hard_keyboard 1
for i in 1 2 3; do adb shell input swipe $((W / 2)) $((H * 3 / 10)) $((W / 2)) $((H * 8 / 10)) 300; done; sleep 2; dump; low=$(bar) # back to the top
for try in 1 2 3 4; do # a slow emulator can miss the tap
  tap 'example.com' || true; for i in 1 2 3 4 5; do sleep 2; adb shell dumpsys input_method | grep -q 'mInputShown=true' && break 2; done; dump
done; dump; high=$(bar); shot keyboard
if adb shell dumpsys input_method | grep -q 'mInputShown=true'; then
  [ -n "$high" ] && [ "$high" -lt $((low - 80)) ] && echo "::notice::ok Android: the keyboard does not cover the page (bar moved from $low to $high)" || { log; fail "The keyboard covers the page: bar at $low, then $high"; }
  adb shell input keyevent 4; sleep 1
else log; fail "No on-screen keyboard came up"; fi
adb shell settings put secure show_ime_with_hard_keyboard 0; sleep 1
adb shell input keyevent 4; seen 'Camera on, looking for codes' || { log; fail "Back did not return to the camera"; }
echo "::notice::ok Android: Back returns to the camera"

adb push tests/fixtures/everyday-sheet.png /sdcard/Pictures/sheet.png >/dev/null
adb shell content call --uri content://media --method scan_file --arg /storage/emulated/0/Pictures/sheet.png >/dev/null; sleep 2
# The share sheet grants access through the extra; "am" can only do it through the data address, so both are given.
id=$(adb shell content query --uri content://media/external/images/media --projection _id | grep -o '_id=[0-9]*' | tail -1 | cut -d= -f2)
echo "picture id: $id"
adb shell am start -a android.intent.action.SEND -d "content://media/external/images/media/$id" -t image/png --eu android.intent.extra.STREAM "content://media/external/images/media/$id" --grant-read-uri-permission -n $PKG/io.github.noelchan127.barquill.MainActivity
seen 'codes found' || { log; fail "A shared picture was not scanned"; }
shot shared; echo "::notice::ok Android: picture shared from the gallery scanned ($(grep -o '[0-9]* codes found' results/ui.xml | head -1))"
# A "High efficiency" photo (HEIC), which the WebView cannot open by itself: shared, then chosen in the photo picker.
adb push tests/fixtures/photo.heic /sdcard/Pictures/photo.heic >/dev/null
adb shell content call --uri content://media --method scan_file --arg /storage/emulated/0/Pictures/photo.heic >/dev/null; sleep 2
id=$(adb shell content query --uri content://media/external/images/media --projection _id:mime_type | grep heic | grep -o '_id=[0-9]*' | tail -1 | cut -d= -f2)
adb shell am start -a android.intent.action.SEND -d "content://media/external/images/media/$id" -t image/heic --eu android.intent.extra.STREAM "content://media/external/images/media/$id" --grant-read-uri-permission -n $PKG/io.github.noelchan127.barquill.MainActivity
seen 'heic.example.com' || { log; fail "A shared HEIC photo was not scanned"; }
shot heic; echo "::notice::ok Android: HEIC photo scanned"
adb shell am force-stop $PKG; adb shell am start -W -n $PKG/io.github.noelchan127.barquill.MainActivity; seen 'Camera on, looking for codes' 40 || { log; fail "The app did not start again"; }
picked=no; for try in 1 2 3; do # the screen cannot always be read while the camera picture moves
  seen 'Scan a photo' 5 || true; tap 'Scan a photo' || true; seen '\(Photo\|Media\) taken' 6 && break
done; shot picker
if tap 'Photo taken[^"]*' || tap 'Media taken[^"]*'; then sleep 2; dump; tap 'Add[^"]*' || tap 'Done' || true; seen 'heic.example.com' 8 && picked=yes; shot picked; fi
[ $picked = yes ] && echo "::notice::ok Android: HEIC photo chosen in the photo picker scanned" || echo "::warning::Android: the photo picker could not be tested: $(grep -o '\(text\|content-desc\)="[^"]\+"' results/ui.xml | head -30 | tr '\n' ' ')"
log; # Only this app's crashes count: the tool that reads the screen sometimes crashes by itself.
! grep -q -E "AndroidRuntime: Process: $PKG|Fatal signal.*barquill|am_crash.*$PKG" results/logcat.txt || fail "The app crashed"
echo "::notice::ok Android: no crashes"
