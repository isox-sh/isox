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
npm install --save-dev @isox-sh/gcp-functions @isox-sh/js
npx isox init @isox-sh/gcp-functions apps/hello --project=my-gcp-project --region=us-central1
npm install --prefix apps/hello
npx isox serve hello
```

If `apps/hello` is part of your package manager's workspace, install its
dependencies from the workspace root instead. The generated HTTP function
listens on port 8080. Open `http://localhost:8080` to call it, or use
`npx isox serve hello --port=8081` to choose another port.

## Build and deploy

```sh
npx isox build hello
npx isox deploy hello
```

The generated build uses [`js:tsc`](/docs/typescript) with
`generatePackageJson: true` to compile `src/index.ts` and write the deployment
manifest to `apps/hello/dist`. Both `gcp-functions:serve` and
`gcp-functions:deploy` run the build first. They use the build target's
`options.outputPath` or its single declared output directory unless you set
their `source` option.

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

See the [package README](https://github.com/isox-sh/plugins/tree/main/packages/gcp-functions)
for other triggers, environment variables, and runtime settings.
