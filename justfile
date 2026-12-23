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

test:
    bun test

# Required before every commit.
check: deps lint typecheck test
