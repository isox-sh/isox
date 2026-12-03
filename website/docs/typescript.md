---
title: "TypeScript executor"
description: "Scaffold and compile TypeScript projects with assets, package generation, and watch mode."
sidebarTitle: "TypeScript"
icon: "code"
---

Use `@isox-sh/js` to scaffold TypeScript libraries, compile them with the
included TypeScript 7 compiler, and run compiled Node.js applications. Requires
Node.js 24+.

## Install

Install the plugin in your workspace:

```sh
npm install --save-dev @isox-sh/js@alpha @isox-sh/eslint@alpha
```

The plugin includes its compiler. A separate TypeScript installation is only
needed for your own `tsc` invocations or other tools that import TypeScript.

## Usage

Create a project inside an existing Isox workspace:

```sh
isox init @isox-sh/js packages/test --import-path=@org/test
isox build test
```

The initializer creates `project.json` with a build target, an ESLint lint target
by default, and a `$schema`
reference (local when core is installed directly, otherwise a versioned unpkg URL),
`tsconfig.build.json` for compilation, and `src/index.ts` in the project.
The linter defaults to `--linter=eslint`, which adds a `lint` target using
`eslint:lint` through [the ESLint add generator](/docs/eslint). It creates a root
flat config when missing and declares the required dev dependencies. Run your
package manager's install command before linting. ESLint is an optional peer of
the JS plugin: install `@isox-sh/js` alone and pass `--linter=none` to skip all
lint setup without needing `@isox-sh/eslint`.
A single workspace-root `tsconfig.json` provides editor settings for all projects;
initialization adds each project's sources to its `include` list. It sets
`noEmit: true`, disables composite mode, and uses the workspace as `rootDir`, so
imports of other projects' sources work before a build. Existing comments,
references, includes, and unrelated settings are preserved.
The editor settings `noEmit: true`, `composite: false`, and `rootDir: "."` are
enforced even when the root config already sets different values. Use
`tsconfig.build.json` for emit, composite builds, or a different source root.
The root editor config extends `tsconfig.base.json` unless it already has an
`extends` setting. Each build config extends `tsconfig.base.json` directly,
enables emit, and keeps `rootDir: "./src"`. The base config is created if missing.
The generated `outDir` mirrors the project's workspace-relative path under the
workspace's `dist/` directory. For example, `packages/test` builds into
`<workspace>/dist/packages/test`, with JavaScript and declarations there.
The initializer also registers missing `js:tsc` defaults in `isox.json`:

```json
{
  "targetDefaults": {
    "js:tsc": {
      "cache": true,
      "outputs": ["{workspaceRoot}/dist/{projectRoot}"]
    }
  }
}
```

Existing values, including `cache: false`, scoped keys and custom output settings,
are preserved. If existing defaults use a different output layout, the new
project gets a local `outputs` override matching its generated `outDir`.
These defaults apply to every matching target in the workspace.
Projects with another `outDir` must override `outputs` to match, including any
separate `declarationDir`. Defaults do not change TypeScript compiler settings.
See [target defaults](/docs/configuration#target-defaults) and [task caching](/docs/task-caching).

The optional `--import-path` adds `compilerOptions.paths["@org/test"]` pointing to
the new entry point, preserving existing settings, aliases, and JSONC comments.
An existing `baseUrl` is respected when computing the mapping.

If TypeScript is installed and `tsc` is available on your `PATH`, run
`tsc --project tsconfig.json` to typecheck without emitting files.
The executor's private compiler does not provide a shell-level `tsc` command.
Use `isox build test` to compile it; build any dependencies first so the executor
can use their declarations.

The `workspace-tsconfig` migration moves unchanged editor configs from older
initializations to the root and adds missing project `$schema` references.
Customized local configs and existing schema references are retained.

The workspace must already contain `isox.json` (created by plain `isox init`).
Relative project paths resolve from the current directory; absolute paths must
also stay inside the workspace. The destination must not exist. Project names
default to the destination directory name; duplicate names and existing import
aliases are rejected. New projects are immediately available to Isox commands.

Install `@isox-sh/js` in your workspace, then define a project command:

```json
{
  "name": "web",
  "targets": {
    "build": {
      "executor": "@isox-sh/js:tsc",
      "options": {
        "tsConfig": "apps/web/tsconfig.build.json"
      }
    }
  }
}
```

The executor can also be written as `js:tsc`. The first-party
`@isox-sh/js` package is checked before an unscoped package named `js`.

Run `isox build web`. `tsConfig` resolves relative to the workspace root; absolute
paths also work. When omitted, it defaults to `tsconfig.json` in the project root.
Use the tsconfig for compiler options, inputs, declarations, and output paths.
Named Isox configurations can override `tsConfig`.

## Build behavior and options

Configure compiler emit in your tsconfig and executor behavior on the build
target. See the [build options](/docs/typescript-builds#executor-options).

### TypeScript state files

Isox tracks build outputs and locks under `.isox/tsc/`. See
[TypeScript state files](/docs/typescript-builds#typescript-state-files).

### Assets

Use [`assets`](/docs/typescript-builds#assets) to copy non-code files into the
build output.

## Generated packages

Set `generatePackageJson: true` to build a distributable npm package. Follow the
[package generation example](/docs/typescript-packages) to build one and
inspect its tarball.

## Watch mode

Use `isox build web --watch` for continuous compilation. See
[watch behavior and configuration](/docs/typescript-builds#watch-mode).

## Run compiled JavaScript

Add a `serve` target alongside your `js:tsc` build target.

```json
{
  "executor": "js:node",
  "cache": false,
  "options": {
    "buildTarget": "build",
    "watch": true
  }
}
```

Run `isox serve web` to build and start Node.js in the build project's directory.
Watch is enabled by default. The executor waits for the first successful build,
restarts Node.js after each successful rebuild, and keeps the current process
running if a build fails. Set `watch: false` or pass `--watch=false` to build and
run once.

- `buildTarget` accepts a local target name or `project:target[:configuration]`.
  `buildTargetOptions` overrides build options such as `tsConfig` or `pollInterval`.
  Configure `serve.dependsOn` for any tasks that must run before the serve executor.
- `js:node` uses the configured TypeScript `outDir` for a `js:tsc` build. For
  other build executors, it uses `outputPath` or a single declared output directory.
  Watch mode uses the build executor's native continuous build results.
- The output `package.json` can specify `main`. Otherwise, Isox looks for
  `index` or `main` with a `.js`, `.mjs`, or `.cjs` extension in the output
  directory or its `src` subdirectory. Use `entryPoint` to select a different
  compiled file with a workspace-relative or absolute path.
- `args` passes arguments to the application. `runtimeArgs` passes flags to
  Node.js, such as `--enable-source-maps`.

## Reusing package generation in plugins

Native plugins can [reuse the package generation helper](/docs/typescript-packages#reusing-package-generation-in-plugins)
from `@isox-sh/js/helpers`.
