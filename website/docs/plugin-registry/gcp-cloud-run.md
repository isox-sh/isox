---
title: "Google Cloud Run"
description: "Build and serve a TypeScript service locally, then deploy Cloud Run services and jobs from source or an image."
icon: "cloud-arrow-up"
---

Use `@isox-sh/gcp-cloud-run` to deploy Cloud Run services and jobs from an
[Isox workspace](/docs/getting-started). Deployment requires the
[Google Cloud CLI](https://docs.cloud.google.com/sdk/docs/install), authenticated
with access to the project and region you deploy to.

## Scaffold a service

```sh
npm install --save-dev @isox-sh/gcp-cloud-run@alpha @types/node@24
npx isox init @isox-sh/gcp-cloud-run apps/api --project=my-gcp-project --region=europe-west1
npx isox serve api
```

The generated `serve` target uses `@isox-sh/gcp-cloud-run:serve` to watch the
build target and restart the Node.js service after each successful rebuild.
The local server defaults to port 8080. Set `PORT` in the local environment to
change it, or pass `--watch=false` to build and start once.

## Build and deploy

Run `npx isox build api` to build locally, or `npx isox deploy api` to build
and deploy the service. The initializer adds this entry under `targets` in
`apps/api/project.json`.

```json
{
  "build": {
    "executor": "@isox-sh/gcp-cloud-run:build",
    "cache": true,
    "outputs": ["{projectRoot}/dist"]
  }
}
```

The build executor uses [`js:tsc`](/docs/typescript) with the project's
`tsconfig.build.json`. It writes the compiled JavaScript and a `package.json`
with `"main": "./index.js"` to `apps/api/dist`. Cloud Run's npm buildpack can
use that entry point to start the service.
[Cloud Run Node.js startup entrypoints](https://docs.cloud.google.com/run/docs/troubleshooting)

The generated build enables [local task caching](/docs/task-caching) by default.
Isox can restore `apps/api/dist` when the build inputs match. Run
`npx isox build api --skip-cache` to force a fresh build. The deploy target still
runs when its build prerequisite is restored from cache.

## Deploy an existing service

For an existing Isox project, install `@isox-sh/gcp-cloud-run`. This
`project.json` deploys the service from its source directory.

```json
{
  "name": "api",
  "targets": {
    "deploy": {
      "executor": "@isox-sh/gcp-cloud-run:deploy",
      "options": {
        "project": "my-gcp-project",
        "region": "europe-west1",
        "source": "apps/api",
        "allowUnauthenticated": false
      }
    }
  }
}
```

Run `npx isox deploy api`. Local `source` paths resolve from the workspace
root. Google Cloud uses the source directory’s Dockerfile when present or
buildpacks otherwise. `source` also accepts a `gs://` archive.

To deploy build output, omit `source` and add the build target to `dependsOn`.
Cloud Run looks for `build` by default. Set `buildTarget` to select a different
target. The plugin uses the target's `options.outputPath` or its single declared
output directory. If a wrapper target has neither, Cloud Run follows its
`options.buildTarget` to find the output. Each bare target name resolves within
the project that declares the reference.

If you already have a container image, set `image` to deploy it directly.

`project` and `region` are required. The service name defaults to the Isox
project name. Set `allowUnauthenticated` to `true` for public invocation or
`false` to require authentication. Omitting it leaves access to Google Cloud.

## Deploy a job

Use the same image, source, or build output options with
`@isox-sh/gcp-cloud-run:deploy-job`. This target deploys a job from an image
and runs up to two tasks at once. Add it to the job project's `targets`.

```json
{
  "deploy-job": {
    "executor": "@isox-sh/gcp-cloud-run:deploy-job",
    "options": {
      "project": "my-gcp-project",
      "region": "europe-west1",
      "image": "europe-west1-docker.pkg.dev/my-gcp-project/jobs/nightly-export:latest",
      "tasks": 4,
      "parallelism": 2
    }
  }
}
```

For a project named `nightly-export`, run `npx isox run nightly-export:deploy-job`.
Set `executeNow: true` to start the job after deployment, or `wait: true` to
start it and wait for completion. Both deploy executors accept `dryRun: true`
to preview the command with environment values and secret references redacted.
Any declared build dependencies still run.

See the [package README](https://github.com/isox-sh/isox/tree/main/packages/gcp-cloud-run)
for scaling, environment variables, secrets, sidecars, and revision settings.
