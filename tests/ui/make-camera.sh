#!/bin/bash
# Makes a short simulated camera clip from the test sheet: panning, slightly tilted, blurred and noisy.
# Usage: make-camera.sh <out.mjpeg>
set -e
ffmpeg -v error -y -loop 1 -i tests/fixtures/test-sheet.png -t 8 -r 15 \
  -vf "rotate=0.06:c=white,crop=1500:844:'(iw-1500)*(0.5+0.5*sin(t*0.8))':'(ih-844)*t/8',scale=1920:1080,gblur=sigma=1.2,eq=contrast=0.75:brightness=-0.05,noise=alls=12:allf=t" \
  -c:v mjpeg -q:v 4 -pix_fmt yuvj420p "$1"
mkdir -p tests/ui/out
# One picture as the Android shell delivers it: brightness only, 1920x1080, turned as a phone's sensor sees it.
ffmpeg -v error -y -i tests/fixtures/test-sheet.png -frames:v 1 -vf "scale=1000:-2,pad=1080:1920:40:(oh-ih)/2:white,transpose=2" -pix_fmt gray -f rawvideo tests/ui/out/frame.gray
# The right-hand half of the sheet's ITF barcode.
ffmpeg -v error -y -i tests/fixtures/test-sheet.png -frames:v 1 -vf "crop=iw*0.17:ih*0.1:iw*0.11:ih*0.85" tests/ui/out/cut.png
