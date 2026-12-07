# @isox-sh/gcp-cloud-run

Deploy Cloud Run services and jobs from a container image or application source. Install and authenticate the [Google Cloud CLI](https://docs.cloud.google.com/sdk/docs/install), then add the plugin to your Isox workspace.

```sh
npm install --save-dev @isox-sh/gcp-cloud-run@alpha
```

## Scaffold a TypeScript service

```sh
npm install --save-dev @isox-sh/gcp-cloud-run@alpha @types/node@24
npx isox init @isox-sh/gcp-cloud-run apps/api --project=my-gcp-project --region=europe-west1
npx isox serve api
```

The generator uses the root `tsconfig.base.json` or creates one if needed.
The `gcp-cloud-run:build` executor uses `js:tsc` to compile with the project's
`tsconfig.build.json`. It writes the compiled JavaScript and a `package.json`
with `"main": "./index.js"` to `apps/api/dist`. Run `npx isox build api` to build
the service on its own.
Isox caches the generated target's output and reuses it when the inputs match.

`gcp-cloud-run:serve` uses `js:node` to run the compiled service. It watches the `build` target
and restarts the Node.js process after each successful build. If a build fails,
the running service stays up while you fix the errors. The service reads `PORT`
and defaults to port 8080. Set `PORT` in the local environment to change it, or
use `npx isox serve api --watch=false` to build and start once.

Run `npx isox deploy api` to build and deploy that directory. Cloud Run's npm
buildpack can start the service using the generated `main` field.
[Cloud Run Node.js startup entrypoints](https://docs.cloud.google.com/run/docs/troubleshooting)

## Deploy an image

Add a target to your service's `project.json`.

```json
{
  "name": "api",
  "targets": {
    "deploy": {
      "executor": "@isox-sh/gcp-cloud-run:deploy",
      "options": {
        "project": "my-gcp-project",
        "region": "europe-west1",
        "image": "europe-west1-docker.pkg.dev/my-gcp-project/services/api:latest",
        "memory": "512Mi",
        "maxInstances": 5,
        "allowUnauthenticated": false,
        "secrets": {
          "DATABASE_PASSWORD": "api-db-password:latest"
        }
      }
    }
  }
}
```

```sh
npx isox deploy api
```

`project` and `region` are required. `name` defaults to the Isox project name. Set `allowUnauthenticated` to `true` for public invocation or `false` to require authentication. Omitting it lets Google Cloud handle access defaults. Unspecified scaling and resource settings also use Google Cloud defaults.

## Deploy from source

In the target above, replace `image` with `source` to select a directory, such as `apps/api`. Relative paths are resolved from the workspace root. A Cloud Storage `gs://` source archive is also supported. Cloud Run builds local source using its `Dockerfile` or Google Cloud buildpacks. Set `dockerFile` to stage a different Dockerfile from your workspace for this deployment.

To deploy a build artifact, specify `buildTarget` and add a dependency on the build. For a target named `build`, the default `buildTarget` is sufficient.

```json
{
  "executor": "@isox-sh/gcp-cloud-run:deploy",
  "dependsOn": ["build"],
  "options": {
    "project": "my-gcp-project",
    "region": "europe-west1",
    "buildTarget": "build"
  }
}
```

The plugin uses the build target's effective `options.outputPath` or its single
declared output directory. If a wrapper target has neither, Cloud Run follows
its `options.buildTarget` until it finds an output. A bare target name resolves
within the project that declares the reference. Use `project:target` or
`project:target:configuration` to select another project or pin a configuration.
The resolved wrapper configuration carries forward when the next target defines
it. Configure `dependsOn` to schedule the build separately.

## Configure containers and revisions

- Provide `envVars` as a map, set `envVarsFile` to a workspace-relative YAML file, or use `clearEnvVars` to clear existing environment variables. Use `secrets` to map environment names to Secret Manager references in `SECRET:VERSION` format.
- For `sidecars`, give each sidecar a unique `container` name and its own `image`. Set `container` and `port` on the main container. Each container can supply its own environment variables, secrets, resource limits, volume mount, and startup dependencies.
- Set `tag` or enable `tagWithVersion` to tag the new revision. The latter derives the tag from the project `package.json` version. Set `noTraffic` to deploy the revision without initially routing requests to it.
- Set `dryRun` to preview the CLI arguments with environment values and secret references redacted. Isox still runs any configured target dependencies.

The installed package lists all options in `executors/deploy/deploy.schema.json`. See the [Cloud Run CLI reference](https://docs.cloud.google.com/sdk/gcloud/reference/run/deploy) for provider-specific settings.

## Deploy a job

Add a `deploy-job` target to your job's `project.json`.

```json
{
  "name": "nightly-export",
  "targets": {
    "deploy-job": {
      "executor": "@isox-sh/gcp-cloud-run:deploy-job",
      "options": {
        "project": "my-gcp-project",
        "region": "europe-west1",
        "image": "europe-west1-docker.pkg.dev/my-gcp-project/jobs/nightly-export:latest",
        "tasks": 4,
        "parallelism": 2,
        "maxRetries": 1,
        "taskTimeout": "15m"
      }
    }
  }
}
```

```sh
npx isox run nightly-export:deploy-job
```

`project` and `region` are required. `name` defaults to the Isox project name.
The target creates or updates the job. Set `executeNow: true` to start it
after deployment, or `wait: true` to start it and wait for it to finish.

For source deployments, use `source` to select a directory or a gzipped
`gs://` archive. To deploy build output, omit `image` and `source` and add a
dependency on the build. `buildTarget` defaults to `build`. Use `dockerFile`
to stage a custom Dockerfile for local source.

Use `container` on the main container when configuring `sidecars`. Each
sidecar needs a unique `container` name and its own `image`. Set `dryRun: true`
to preview the command with environment values and secret references redacted.

See `executors/deploy-job/deploy-job.schema.json` for the executor options
and the [Cloud Run jobs CLI reference](https://docs.cloud.google.com/sdk/gcloud/reference/run/jobs/deploy) for provider flag behavior.
