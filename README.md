# Playwright Offline Analyzer

An offline analyzer for Playwright trace ZIPs, built around a causal root-cause diff engine.

## Start here

Requires Node.js 22.13+ (uses Node's built-in SQLite module) and the `sqlite3` executable for convenient database inspection. The runtime reader uses only Node built-ins.

```sh
npm run start -- help
npm run index -- ./traces --db ./.data/traces.sqlite
```

Node's built-in TypeScript stripping runs the CLI without a build step. `npm install` provides TypeScript and Node type definitions for typechecking.

## Planned sessions

1. Trace generator, ZIP/NDJSON reader, and SQLite schema.
2. Per-trace causal graph, affine-gap action alignment, and aligned-window matching.
3. Structural DOM differ, root-cause classifier, and benchmark scorer.
4. Flake ranking CLI and localhost Chrome comparison viewer.

The SQLite schema and reader are the first implementation slice. Trace generation and the diff engine will build on the normalized events produced here.
