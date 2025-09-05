#!/bin/bash

# Quick script to run build fixer on platform repo
# Place this in the platform repo root for easy access

# Capture current build failure
echo "🔧 Attempting to build and capture errors..."
pnpm run build 2>&1 | tee /tmp/platform-build.log

if [ ${PIPESTATUS[0]} -eq 0 ]; then
  echo "✅ Build succeeded! No fixes needed."
  exit 0
fi

echo "❌ Build failed. Starting build fixer..."

# Run the build fixer
cd ../build-fixer/platform-setup
./fix-platform-build.sh -l /tmp/platform-build.log "$@"