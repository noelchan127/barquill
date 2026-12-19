#!/bin/bash
# Makes a short simulated camera clip from the test sheet: panning, slightly tilted, blurred and noisy.
# Usage: make-camera.sh <out.mjpeg>
set -e
ffmpeg -v error -y -loop 1 -i tests/fixtures/test-sheet.png -t 8 -r 15 \
  -vf "rotate=0.06:c=white,crop=1500:844:'(iw-1500)*(0.5+0.5*sin(t*0.8))':'(ih-844)*t/8',scale=1920:1080,gblur=sigma=1.2,eq=contrast=0.75:brightness=-0.05,noise=alls=12:allf=t" \
  -c:v mjpeg -q:v 4 -pix_fmt yuvj420p "$1"
