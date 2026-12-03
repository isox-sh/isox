---
title: "Vercel"
description: "Build applications with the Vercel CLI and deploy the prebuilt output from Isox."
icon: "rocket"
---

Use `@isox-sh/vercel` to run `vercel build` and deploy the resulting
`.vercel/output` from an existing [Isox project](/docs/getting-started).

## Add build and deploy targets

```sh
npm install --save-dev @isox-sh/vercel@alpha vercel
npx isox add @isox-sh/vercel web
```

The generator adds `vercel-build` and `vercel-deploy` to the project named
`web`. Link the application directory with `vercel link` or supply both
`VERCEL_PROJECT_ID` and `VERCEL_ORG_ID`. For CI, set `VERCEL_TOKEN` in the
environment. Keep the project's `.vercel/` directory out of version control.

## Build and deploy

```sh
npx isox vercel-build web
npx isox vercel-deploy web
```

These commands use Vercel's preview environment. For production, pass
`--config=production` to both targets so the build settings match the
deployment. With project IDs set, the build refreshes settings via
`vercel pull`. Set `pull: false` to use local settings or `pull: true` to
refresh a linked project.

## Use an Isox build target

Set `buildTarget` on the generated `vercel-build` target to let Vercel run
an Isox build. This example calls the existing `web:build` target for a Vite app.

```json
{
  "executor": "@isox-sh/vercel:build",
  "options": {
    "buildTarget": "web:build",
    "framework": "vite",
    "outputPath": "dist/apps/web"
  },
  "configurations": {
    "production": { "deployment": "production" }
  }
}
```

`buildTarget` accepts `target`, `project:target`, or
`project:target:configuration`. Without an explicit configuration in `buildTarget`, the application build
uses the Vercel target’s selected configuration when the build defines it. The executor
uses the build target's `outputPath` if you omit the override. Paths are
workspace-relative.

See the [package README](https://github.com/isox-sh/isox/tree/main/packages/vercel)
for additional options.
