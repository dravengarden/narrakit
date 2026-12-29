default:
    @just --list

deps:
    bun install --frozen-lockfile

format:
    biome check --write .

lint:
    biome check .

typecheck:
    bunx tsc --noEmit -p tsconfig.json
    bunx tsc --noEmit -p packages/dom
    bunx tsc --noEmit -p packages/cli

test:
    bun test

# Required before every commit.
check: deps lint typecheck test browser

browser:
    scripts/pack-web.sh 0.1.0
    node scripts/browser.mjs
