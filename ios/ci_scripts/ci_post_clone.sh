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

release_version=""
if [ -n "${CI_TAG:-}" ]; then
  if ! printf '%s\n' "$CI_TAG" | grep -Eq '^v[0-9]+\.[0-9]+\.[0-9]+$'; then
    echo "Release tags must use the vMAJOR.MINOR.PATCH format." >&2
    exit 1
  fi
  release_version="${CI_TAG#v}"
fi

if [ -n "${CI_BUILD_NUMBER:-}" ]; then
  if ! printf '%s\n' "$CI_BUILD_NUMBER" | grep -Eq '^[0-9]+$'; then
    echo "Xcode Cloud build number must be an integer." >&2
    exit 1
  fi
  /usr/libexec/PlistBuddy -c "Set :CFBundleVersion $CI_BUILD_NUMBER" Quotex/Info.plist
fi

if [ -n "$release_version" ]; then
  /usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString $release_version" Quotex/Info.plist
fi

if [ -n "${CI_BUILD_NUMBER:-}" ] || [ -n "$release_version" ]; then
  ruby - Quotex.xcodeproj/project.pbxproj "$CI_BUILD_NUMBER" "$release_version" <<'RUBY'
project_path, build_number, release_version = ARGV
project = File.read(project_path)

unless build_number.empty?
  updated = project.gsub(/^(\s*CURRENT_PROJECT_VERSION = )[^;]+;/) do
    "#{Regexp.last_match(1)}#{build_number};"
  end
  abort "Could not update CURRENT_PROJECT_VERSION in Xcode project." if updated == project
  project = updated
end

unless release_version.empty?
  updated = project.gsub(/^(\s*MARKETING_VERSION = )[^;]+;/) do
    "#{Regexp.last_match(1)}#{release_version};"
  end
  abort "Could not update MARKETING_VERSION in Xcode project." if updated == project
  project = updated
end

File.write(project_path, project)
RUBY
fi

