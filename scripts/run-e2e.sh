#!/bin/bash
set -e

: "${E2E_EMAIL:?Configure the E2E_EMAIL GitHub Actions secret}"
: "${E2E_PASSWORD:?Configure the E2E_PASSWORD GitHub Actions secret}"

echo "📲 Installing APK on the emulator..."
adb install app.apk
adb shell pm grant com.quotex.mobile.dev android.permission.CAMERA

echo "🧪 Running Maestro E2E tests..."
maestro test \
  -e "E2E_EMAIL=$E2E_EMAIL" \
  -e "E2E_PASSWORD=$E2E_PASSWORD" \
  .maestro/authenticated_smoke.yaml
