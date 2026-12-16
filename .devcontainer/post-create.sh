#!/bin/sh
# Tools the reverse-engineering and emulator work uses on top of the base image.
# Renode, Ghidra and the Playwright scripts live in re-work/tools/ (git-ignored, kept
# in the workspace), so only system packages and the Playwright browser are set up here.
set -e

sudo chown -R vscode:vscode /home/vscode/.claude

sudo apt-get update -qq
# openjdk: Ghidra. binutils-arm-none-eabi: re-work/dis.sh. poppler-utils: reading PDFs.
# dosfstools, mtools: building the emulator's SD card image (emu/scripts/mkcard.sh).
# libavif-bin: converting panel screenshots.
sudo apt-get install -y -qq --no-install-recommends \
  openjdk-21-jdk-headless binutils-arm-none-eabi poppler-utils \
  dosfstools mtools libavif-bin

npm install

# Headless Firefox for the panel tests in re-work/tools/ (only if that folder exists).
if [ -f re-work/tools/package.json ]; then
  (cd re-work/tools && npm install && npx playwright install --with-deps firefox)
fi
