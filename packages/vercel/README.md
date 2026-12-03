# @isox-sh/vercel

Build applications with the Vercel CLI and deploy the prebuilt `.vercel/output`
from an Isox project.

## Setup

```sh
npm install -D @isox-sh/vercel@alpha vercel
npx isox add @isox-sh/vercel web
```

The generator adds `vercel-build` and `vercel-deploy` to the existing Isox
project. Link the project directory with `vercel link`, or supply both
`VERCEL_PROJECT_ID` and `VERCEL_ORG_ID`. For CI, set `VERCEL_TOKEN` in the
environment. Keep the project's `.vercel/` directory out of source control.

```sh
npx isox vercel-build web
npx isox vercel-deploy web

npx isox vercel-build web --config=production
npx isox vercel-deploy web --config=production
```

Use the same environment for both targets. With project IDs set, the build
refreshes settings and environment variables through `vercel pull`. Set
`pull: false` to use local settings, or `pull: true` to refresh a linked project.

## Executors

Both executors accept `projectId` and `orgId` to override the corresponding
environment variables, `deployment` (`preview` or `production`), `debug`, and
`config` (a workspace-relative Vercel JSON config path).

### Build

Use `@isox-sh/vercel:build` to run `vercel build` with the application's Vercel
project settings or repo configuration.
[Vercel project configuration](https://vercel.com/docs/project-configuration)

Set `buildTarget` when Vercel needs to run an Isox target during its build. You
can also set `framework` and `outputPath` on the Isox target to override the
Vercel preset and application output directory. `envVars` adds variables to the
build process. Use project settings or `engines.node` in your application
manifest to select Vercel's Node.js runtime.

```json
{
  "vercel-build": {
    "executor": "@isox-sh/vercel:build",
    "options": {
      "buildTarget": "web:build",
      "framework": "vite",
      "outputPath": "dist/apps/web"
    }
  }
}
```

`buildTarget` accepts `target`, `project:target`, or
`project:target:configuration`. If the application target defines the selected
Isox configuration, it inherits that configuration by default. Its
`outputPath` can be used when no Vercel build `outputPath` is set. Paths are
relative to the workspace. For a `vercel.ts` project, set build overrides in the
programmatic Vercel config.

### Deploy

Use `@isox-sh/vercel:deploy` to run `vercel deploy --prebuilt` from the project
directory. Run the build target first or restore its `.vercel/output` in your
deployment job. Set `regions` to choose function regions or `archive: "tgz"` to
upload a compressed artifact.

See the Vercel CLI reference for [build](https://vercel.com/docs/cli/build),
[deploy](https://vercel.com/docs/cli/deploy), and
[project linking](https://vercel.com/docs/cli/global-options#project).
