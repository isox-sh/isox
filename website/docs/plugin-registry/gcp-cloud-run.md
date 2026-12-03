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
npm install --save-dev @isox-sh/gcp-cloud-run @isox-sh/js @types/node@24
npx isox init @isox-sh/gcp-cloud-run apps/api --project=my-gcp-project --region=europe-west1
npx isox serve api
```

The initializer adds `build`, `serve`, and `deploy` targets. The build writes
compiled JavaScript, a deployment manifest, and a `Procfile` to `apps/api/dist`.
The `Procfile` tells Google Cloud’s buildpack to start the service with
`node index.js`. [Google Cloud’s Procfile documentation](https://docs.cloud.google.com/docs/buildpacks/about-procfile)

The local server listens on port 8080 by default and restarts after each
successful rebuild. Run `npx isox deploy api` to build and deploy that directory.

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

To deploy the output of an Isox target, replace `source` with `buildTarget` and
add the build target to `dependsOn`. The plugin uses its `options.outputPath`
or its single declared output directory. If you already have a container image,
use `image` in place of `source`.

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

See the [package README](https://github.com/isox-sh/plugins/tree/main/packages/gcp-cloud-run)
for scaling, environment variables, secrets, sidecars, and revision settings.
