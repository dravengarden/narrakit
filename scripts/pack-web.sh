#!/usr/bin/env bash
# Builds one dependency-free package for web hosts: dist/narrakit-web-<version>.tgz
set -euo pipefail
cd "$(dirname "$0")/.."
version="${1:?usage: pack-web.sh <version>}"
out="$(mktemp -d -p "${TMPDIR:-/tmp}")"
trap 'rm -rf "$out"' EXIT
root="$out/package"
mkdir -p "$root" dist
bun build packages/dom/src/web.ts --minify --target=browser --format=esm --outfile="$root/index.js" >/dev/null
cp packages/dom/src/narrakit.css LICENSE "$root/"
cp packages/dom/README.md "$root/"
bunx tsc -p packages/dom --noEmit false --declaration --emitDeclarationOnly --rootDir packages \
  --outDir "$out/types"
# Workspace imports resolve through node_modules, which tsc never emits, so core needs its own run.
bunx tsc packages/core/src/index.ts --declaration --emitDeclarationOnly --allowImportingTsExtensions \
  --strict --skipLibCheck --target es2023 --module esnext --moduleResolution bundler \
  --outDir "$out/types/core/src"
for name in core dom; do
  mkdir -p "$root/types/$name"
  cp "$out/types/$name/src/"*.d.ts "$root/types/$name/"
done
rm -f "$root"/types/*/*.test.d.ts
sed -i -E 's#"@narrakit/core"#"../core/index.js"#; s#(from "\./[^"]+)\.ts"#\1.js"#' "$root"/types/*/*.d.ts
cat > "$root/package.json" <<JSON
{
  "name": "@narrakit/web",
  "version": "$version",
  "license": "MIT",
  "type": "module",
  "sideEffects": ["*.css"],
  "exports": {
    ".": { "types": "./types/dom/web.d.ts", "default": "./index.js" },
    "./narrakit.css": "./narrakit.css"
  }
}
JSON
tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner -C "$out" -cf - package | gzip -n9 \
  > "dist/narrakit-web-$version.tgz"
ls -l "dist/narrakit-web-$version.tgz"
