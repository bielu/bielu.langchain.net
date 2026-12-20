# Puts the npm packages of a package-lock.json in /tmp/sdk: the one in the folder $1, by default the one next to this file.
# The image already has those, unless it was built for another lock file.
set -e
FROM=${1:-$(dirname "$0")}
[ -d /tmp/sdk/node_modules ] && cmp -s "$FROM/package-lock.json" /tmp/sdk/package-lock.json && exit 0
rm -rf /tmp/sdk/node_modules
mkdir -p /tmp/sdk
cp "$FROM/package.json" "$FROM/package-lock.json" /tmp/sdk/
cd /tmp/sdk && npm ci --ignore-scripts --no-audit --no-fund >/dev/null
