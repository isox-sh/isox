---
title: "TypeScript package generation"
description: "Build a distributable TypeScript package with its manifest, exports, and runtime dependencies."
icon: "box"
---

Use `generatePackageJson` on a [`js:tsc` build target](/docs/typescript) to
prepare a package you can pack or publish from the compiler's output directory.

## Generate and inspect a package

Start with an initialized workspace and the [TypeScript plugin](/docs/typescript#install).
Scaffold a library named `shared`.

```sh
npx isox init @isox-sh/js packages/shared --linter=none
```

Add a manifest at `packages/shared/package.json` to choose its npm name and
version.

```json
{
  "name": "@example/shared",
  "version": "0.1.0"
}
```

Set these options on the generated `build` target in
`packages/shared/project.json`.

```json
{
  "executor": "js:tsc",
  "options": {
    "tsConfig": "packages/shared/tsconfig.build.json",
    "generatePackageJson": true,
    "generateExportsField": true
  }
}
```

Build the library and use `npm pack --dry-run` to list the tarball contents.

```sh
npx isox build shared
npm pack --dry-run ./dist/packages/shared
```

The generated manifest lives at `dist/packages/shared/package.json`, alongside
`index.js` and `index.d.ts`. If you change the compiler's `outDir`, inspect
that directory and update the target's [declared outputs](/docs/cache-outputs).

## Generated packages

### Package metadata and exports

A source manifest must have a name and a valid version. Without one, Isox uses
the project name and the root's version, falling back to `0.0.0`. It copies
package metadata, preserves runtime, optional, and peer dependencies, and
removes scripts, dev dependencies, workspace settings, and the `files` allowlist
from the generated manifest. Set `removePackageManager: true` in the build target
or helper options to omit the source manifest’s `packageManager` field. The
source manifest stays intact.

For a library without explicit entry points, the compiler's `index.js`,
`index.mjs`, or `index.cjs` and corresponding declarations supply defaults.
Isox rewrites and validates explicit entries, including `main`, `types`, `bin`,
and `exports`, against the files in the build. Declarations written to a
separate `declarationDir` are copied under `types/` and their export and
declaration-map paths follow.

`generateExportsField` adds a root export when the package has a `main`
entry. To expose additional modules, set `additionalEntryPoints` alongside it.
Create `packages/shared/src/feature.ts` in the library from the example above.

```ts
export const feature = true
```

Then merge this field into the build target’s `options` and run
`npx isox build shared` again. The package exports the emitted `feature.js`
and `feature.d.ts` at `@example/shared/feature`.

```json
{
  "additionalEntryPoints": {
    "./feature": { "types": "./feature.d.ts", "default": "./feature.js" }
  }
}
```

These paths are relative to the output package. Existing exports take
precedence. To add subpaths to conditional root exports, put the root
conditions under `"."` in an exports map first.

### Plugin registries and workspace versions

For plugins, Isox copies and rewrites the `executors`, `generators`, and
`migrations` registries declared in the manifest, including referenced schemas.
A registry-only package can omit a root entry point. Package-local README,
license, and notice files are copied when present.

`workspace:*`, `workspace:^`, and `workspace:~` become publishable ranges based
on the referenced Isox project's name and version. Workspace aliases and
relative references also work. Unresolved workspace references or unsupported
ranges fail the build. Generated packages have no lockfile.

### Dependency detection

Isox inspects the build's TypeScript and JavaScript sources, including runtime
imports and re-exports, literal `import()`, `require()`, and
`require.resolve()` calls. It recognizes module-local `createRequire` calls
using `__filename` or `import.meta.url`. Type-only imports add dependencies
on local workspace packages so published declarations can resolve their types.

Relative paths, Node.js built-ins, self-imports, aliases within the project, and
external type-only imports are skipped. The package generator scans the build's
inputs independently of the workspace dependency graph in `discovery.json`.

### Dependency versions

Existing runtime, optional, and peer dependencies keep their ranges and
classification. For each newly detected package, Isox looks for a version in
the project manifest, then the workspace root manifest, including dev
dependencies, then matching Isox projects. Scoped subpaths resolve to the
package name, and npm aliases are preserved. If Isox cannot determine a range,
add the dependency to your project manifest and rebuild.

### Output and failures

Set `publishConfig.exports` to override the source exports for publishing. Use
paths relative to the generated package. Isox removes
`publishConfig.directory` and `publishConfig.linkDirectory` from the generated
manifest so the output directory can be packed directly.

A TypeScript error preserves previous output. Isox writes the generated
manifest after compilation and packaging validation pass. A packaging error
fails the build even if the compiler has already emitted new files.

## Reusing package generation in plugins

Import `generatePackageJson` and its `PackageJsonOptions` and
`PackageJsonContext` types from `@isox-sh/js/helpers` or
`@isox-sh/js/helpers/package-json`.

```ts
import { generatePackageJson } from '@isox-sh/js/helpers'

const files = await generatePackageJson(
  { generateExportsField: true },
  context,
  outDir,
  emittedFiles,
  assets,
  declarationDir,
)
```

`emittedFiles` is a set of absolute compiler output paths. `assets` maps
absolute output paths to buffers. Pass `declarationDir` when declarations
were emitted separately. The returned `Map<string, Buffer>` includes the
manifest and supporting package files for the calling plugin to validate and
write.

The TypeScript executor supplies `tsConfig` and `sourceFiles` for dependency
detection. When calling the helper yourself, you can pass the same options.
Without them, the helper uses the nearest tsconfig or scans emitted JavaScript
if it finds no tsconfig.
