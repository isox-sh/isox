# @isox-sh/gcp-functions

Build, run, and deploy Gen 2 Node.js functions with Isox. Deployment requires an
authenticated Google Cloud CLI.

```sh
npm install -D @isox-sh/gcp-functions@alpha
npx isox init @isox-sh/gcp-functions apps/hello --region=us-central1 --project=my-gcp-project
npm install --prefix apps/hello
npx isox serve hello
```

If the new function is a workspace package, install dependencies from the
workspace root. The generated HTTP function listens on port 8080 by default.
Use the `port` option for each project and
`isox run-many --target serve --projects hello,other --parallel 2` to run local
functions together.

## Targets

| Executor | Options |
| --- | --- |
| `gcp-functions:build` | Set `main` and `outputPath` for a deployment package. Use `tsConfig` and `assets` to configure the build. |
| `gcp-functions:serve` | Set `port`, `source`, `entryPoint`, or `signatureType` as needed. The handler and trigger default to the deploy target's settings. |
| `gcp-functions:deploy` | Set `region` and optionally `project` and `source`. The function name defaults to the Isox project name. |

The initializer uses the workspace's `tsconfig.base.json` or creates it when
missing. It creates a cached build target that writes a deployment package to
`apps/hello/dist`. Run `npx isox build hello` to build it directly. The generated
serve and deploy targets run the build first and use its output directory.

## Build an existing function

For an existing function, set `main` to the workspace-relative TypeScript
entry and `outputPath` to the deployment directory. Declare the same directory
under the target's `outputs`. The executor uses the project's
`tsconfig.build.json` unless you set `tsConfig`.

```json
{
  "executor": "@isox-sh/gcp-functions:build",
  "options": {
    "tsConfig": "apps/hello/tsconfig.app.json",
    "main": "apps/hello/src/main.ts",
    "outputPath": "dist/apps/hello",
    "assets": [{ "input": "apps/hello", "glob": "assets/**/*" }]
  },
  "outputs": ["{workspaceRoot}/dist/apps/hello"]
}
```

`js:tsc` uses NodeNext resolution to emit CommonJS for Node.js 24. It compiles
imported workspace sources, including exact and wildcard TypeScript path
aliases, and rewrites their imports to ordinary relative paths. The generated
`package.json` includes the Functions Framework and other runtime dependencies.
Its `main` points to the emitted module. The deploy target's `entryPoint` names
the handler exported by that module.

Use `assets` to copy files into the deployment package. For templates that need
compiling, add a workspace-owned generator as a `dependsOn` prerequisite and
configure TypeScript to resolve the generated modules. The function build
compiles and packages those modules with the rest of the source.

For Yarn builds, pin Yarn 4 in `packageManager`, use the `node-modules` linker,
and install the workspace dependencies before building. The artifact includes a pruned
`yarn.lock` and its Yarn configuration. To verify the package, copy it outside
the workspace and run `yarn install --immutable` there. Include the workspace
Yarn configuration and shared assets in the inputs of cached builds.

Serve and deploy use the build target's `options.outputPath` or its single
declared output directory. Set `source` to select a different directory.

## Deploy

The generated deploy target runs the build first. Run it with
`npx isox deploy hello`. Use `allowUnauthenticated: true` to allow public HTTP
invocation, or `false` to require authentication. If you omit it, Google Cloud
leaves the service's invocation permissions in place.

The default runtime is `nodejs24`. Set `runtime: "nodejs26"` in your deploy
target or pass `--runtime=nodejs26` when scaffolding to opt into the Node.js 26
preview. The plugin uses `gcloud beta functions deploy` for that runtime.
[Google Cloud runtime support](https://docs.cloud.google.com/functions/docs/runtime-support)

Migrate any Gen 1 function and remove its `gen` option before using these targets.
The executor supports `memory`, `minInstances`, `maxInstances`, `timeout`
in seconds, `cpu`, and `concurrency`. Set `maxInstances: 0` to clear the limit
and specify `memory` when setting `cpu`.

Use `trigger: "topic"` or `"bucket"` with `triggerValue` for Pub/Sub and
Cloud Storage. For a legacy event, set `trigger: "resource"`, `triggerEvent`,
and `triggerValue`. For Eventarc, use `trigger: "event"` and set
`triggerEventFilters` with a `type` entry and any filters required for the
chosen event.

```json
{
  "executor": "@isox-sh/gcp-functions:deploy",
  "dependsOn": ["build"],
  "options": {
    "functionName": "process-message",
    "entryPoint": "handleMessage",
    "region": "us-central1",
    "project": "my-gcp-project",
    "trigger": "topic",
    "triggerValue": "incoming-messages",
    "envVars": { "NODE_ENV": "production" },
    "secrets": { "API_KEY": "message-api-key:latest" }
  }
}
```

Use `envVarsFile` for a workspace-relative YAML file in place of `envVars`.
Set the runtime identity and networking with `serviceAccount`, `vpcConnector`,
`ingressSettings`, and `egressSettings`. `cloudSqlInstance` attaches
an instance to the underlying Cloud Run service after deployment.
