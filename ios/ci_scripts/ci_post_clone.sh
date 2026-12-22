#!/bin/sh
set -e

cd "$CI_PRIMARY_REPOSITORY_PATH"

if ! printf '%s\n' "${CI_BUILD_NUMBER:-}" | grep -Eq '^[0-9]+$'; then
  echo "Xcode Cloud build number must be provided as an integer." >&2
  exit 1
fi

NODE_VERSION="$(cat .nvmrc)"
case "$NODE_VERSION" in
  ''|*[!0-9]*)
    echo ".nvmrc must contain only a Node.js major version (for example 22)." >&2
    exit 1
    ;;
esac

if ! command -v node >/dev/null 2>&1 || \
  [ "$(node -p 'process.versions.node.split(".")[0]')" != "$NODE_VERSION" ]; then
  brew install "node@$NODE_VERSION"
  export PATH="$(brew --prefix "node@$NODE_VERSION")/bin:$PATH"
fi

npm ci

cd "$CI_PRIMARY_REPOSITORY_PATH/ios"

POD_VERSION="$(awk '/^COCOAPODS:/ {print $2}' Podfile.lock)"
if ! printf '%s\n' "$POD_VERSION" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$'; then
  echo "Could not read the CocoaPods version from Podfile.lock." >&2
  exit 1
fi

if ! command -v pod >/dev/null 2>&1 || [ "$(pod --version)" != "$POD_VERSION" ]; then
  if ! gem list --local --exact cocoapods --version "$POD_VERSION" | grep -q .; then
    gem install --user-install cocoapods -v "$POD_VERSION" --no-document
  fi
fi
export PATH="$(ruby -rrubygems -e 'print Gem.user_dir')/bin:$PATH"

pod "_$POD_VERSION_" install --deployment

ruby - Quotex.xcodeproj/project.pbxproj "$CI_BUILD_NUMBER" <<'RUBY'
project_path, build_number = ARGV
project = File.read(project_path)

updated = project.gsub(/^(\s*CURRENT_PROJECT_VERSION = )[^;]+;/) do
  "#{Regexp.last_match(1)}#{build_number};"
end
abort "Could not update CURRENT_PROJECT_VERSION in Xcode project." if updated == project

File.write(project_path, updated)
RUBY
