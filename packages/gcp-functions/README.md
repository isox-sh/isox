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
| `gcp-functions:build` | Uses `tsconfig.build.json` and generates a deployment manifest. Set `tsConfig` or `assets` to customize the build. |
| `gcp-functions:serve` | Set `port`, `source`, `entryPoint`, or `signatureType` as needed. The handler and trigger default to the deploy target's settings. |
| `gcp-functions:deploy` | Set `region` and optionally `project` and `source`. The function name defaults to the Isox project name. |

The initializer uses the workspace's `tsconfig.base.json` or creates it when
missing. It creates a cached build target that writes a deployment package to
`apps/hello/dist`. Run `npx isox build hello` to build it directly. The generated
serve and deploy targets run the build first and use its output directory.

## Build an existing function

Set `outDir` in the function's TypeScript configuration and declare the same
directory under the build target's `outputs`. In the function's source
`package.json`, set `main` to the emitted JavaScript entry, relative to that
manifest. For example, use `"./dist/main.js"` when the function builds to its
own `dist` directory. Add `@google-cloud/functions-framework` and any dependencies
loaded at runtime to the function package.

```json
{
  "executor": "@isox-sh/gcp-functions:build",
  "options": {
    "tsConfig": "apps/hello/tsconfig.build.json",
    "assets": [{ "input": "apps/hello", "glob": "assets/**/*" }]
  },
  "outputs": ["{projectRoot}/dist"]
}
```

The build uses `js:tsc` and writes the compiled modules, assets, and generated
`package.json` into `outDir`. The generated `main` points to the emitted entry
relative to the output directory. Set the deploy target's `entryPoint` to the
handler exported by that module.

Set `generateLockFile: true` in the build options to resolve a deployment
lockfile with your workspace package manager.

Use normal package dependencies for shared code that is available to the
deployment install. Keep any application-specific bundling or template
generation in a workspace target. Point serve and deploy at that target's
output when it produces the deployment package.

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
