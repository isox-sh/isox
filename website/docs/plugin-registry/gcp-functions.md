---
title: "Google Cloud Functions"
description: "Scaffold, build, serve, and deploy Gen 2 Node.js functions with Isox."
icon: "bolt"
---

Use `@isox-sh/gcp-functions` to develop Gen 2 Node.js functions in an
[Isox workspace](/docs/getting-started). Deployment requires an authenticated
[Google Cloud CLI](https://docs.cloud.google.com/sdk/docs/install).

## Scaffold and run a function

```sh
npm install --save-dev @isox-sh/gcp-functions@alpha
npx isox init @isox-sh/gcp-functions apps/hello --project=my-gcp-project --region=us-central1
npm install --prefix apps/hello
npx isox serve hello
```

If `apps/hello` is part of your package manager's workspace, install its
dependencies from the workspace root instead. The generated `serve` target
uses `@isox-sh/gcp-functions:serve` to build the function and start the
Functions Framework. Open `http://localhost:8080` to call the HTTP function,
or run `npx isox serve hello --port=8081` to choose another port.

## Build and deploy

```sh
npx isox build hello
npx isox deploy hello
```

The initializer adds this entry under `targets` in `apps/hello/project.json`.

```json
{
  "build": {
    "executor": "@isox-sh/gcp-functions:build",
    "outputs": ["{projectRoot}/dist"],
    "cache": true
  }
}
```

The build executor uses [`js:tsc`](/docs/typescript) with the project's
`tsconfig.build.json`. It writes an installable package to `apps/hello/dist`
with the compiled modules and a generated `package.json`. The initializer sets
`main` to the emitted module, and the deploy target's `entryPoint` selects the
exported handler. To configure an existing function, set `main` in the function
package and declare its TypeScript `outDir` under the build target's `outputs`.
Set `tsConfig` on the build target to use a different compiler configuration.

The generated build enables [local task caching](/docs/task-caching) by default.
Isox can restore `apps/hello/dist` when the build inputs match. Use
`npx isox build hello --skip-cache` to force a fresh build.

Both serve and deploy depend on the build target and run even when Isox
restores its output from cache. They use the build target's `options.outputPath`
or its single declared output directory unless you set their `source` option.

The generated deploy target uses `nodejs24` and an HTTP trigger. Set
`allowUnauthenticated: true` to enable public HTTP invocation or
`false` to require authentication. Omitting it preserves the function's
invocation permissions.

## Configure an existing function

Merge the `deploy` entry below into the existing `targets` in your `project.json`.
It runs the `build` target and deploys a Pub/Sub function with `handleMessage`
as its entry point.

```json
{
  "targets": {
    "deploy": {
      "executor": "@isox-sh/gcp-functions:deploy",
      "dependsOn": [
        "build"
      ],
      "options": {
        "project": "my-gcp-project",
        "region": "us-central1",
        "entryPoint": "handleMessage",
        "trigger": "topic",
        "triggerValue": "incoming-messages"
      }
    }
  }
}
```

Set `region` and, if needed, `project`, `functionName`, and `source`.
For a locally runnable target, use `@isox-sh/gcp-functions:serve` with the
Google Cloud Functions Framework installed in the function project. The local
handler and signature type default to the deploy target's settings.

See the [package README](https://github.com/isox-sh/isox/tree/main/packages/gcp-functions)
for other triggers, environment variables, and runtime settings.
