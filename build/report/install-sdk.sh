# Puts the npm packages of package-lock.json in /tmp/sdk. The image already has them, unless it was built for another lock file.
set -e
FROM=$(dirname "$0")
[ -d /tmp/sdk/node_modules ] && cmp -s "$FROM/package-lock.json" /tmp/sdk/package-lock.json && exit 0
mkdir -p /tmp/sdk
cp "$FROM/package.json" "$FROM/package-lock.json" /tmp/sdk/
cd /tmp/sdk && npm ci --ignore-scripts --no-audit --no-fund >/dev/null
