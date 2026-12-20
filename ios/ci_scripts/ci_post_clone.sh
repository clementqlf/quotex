#!/bin/sh
set -e

# Navigate to repository root
cd "$CI_PRIMARY_REPOSITORY_PATH"

# Install Node.js if not available
if ! command -v node >/dev/null 2>&1; then
  brew install node
fi

# Install JS dependencies
npm ci

# Install CocoaPods if not available
if ! command -v pod >/dev/null 2>&1; then
  brew install cocoapods
fi

# Install iOS pods
cd "$CI_PRIMARY_REPOSITORY_PATH/ios"
pod install

