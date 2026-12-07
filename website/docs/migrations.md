---
title: "Updating Isox and running migrations"
description: "Plan Isox package upgrades, review migration plans, and run or retry migration scripts."
sidebarTitle: "Updating Isox"
icon: "arrows-rotate"
---

Upgrade Isox by planning the update, reviewing the changes, installing packages,
and running the selected migration scripts.

## Plan and run an update

```sh
pnpm exec isox migrate 1.0.0-alpha.11
# Review package.json and migrations.json before installing.
pnpm install
pnpm exec isox migrate --run-migrations
```

These examples use pnpm. With npm or Yarn, invoke the local CLI with `npx isox`
or `yarn isox`, and use your package manager to install dependencies. Choose
an exact newer version for prerelease upgrades. `latest` selects the npm
`latest` release of the first matching package and uses its version for the rest.

Planning updates the root `package.json` entries for `@isox-sh/*` in
`dependencies`, `devDependencies`, and `optionalDependencies`. Use it when all
of your registry `@isox-sh/*` packages share the target version. In a workspace
with independently versioned [registry plugins](/docs/plugin-registry), update
packages with your package manager and follow their migration instructions.

Planning keeps `^` and `~` prefixes and skips `workspace:`, `file:`, and `link:`
dependencies. Packages must be installed because their versions determine which
migrations apply. The planner accepts exact versions or versions prefixed with
`^` or `~` in the manifest and rejects downgrades.

The command writes an editable `migrations.json` containing scripts newer than
the installed version and no newer than the target version. Review both files
before installing. Planning uses npm and its registry configuration to read
published metadata; packages declaring migrations are installed into a temporary
directory with lifecycle scripts disabled, then removed. Your workspace lockfile
is updated by your own install command.

## Review and rerun migration plans

An existing plan is never overwritten. After a successful upgrade, remove it or
keep it for teammates to rerun, then remove it before planning the next upgrade.
Even upgrades without scripts create an empty plan. The runner executes entries
in file order, stops on the first failure, and leaves the plan intact. Fix a
failure and rerun, or remove already completed entries from the plan. Migrations
should be idempotent. A failed script can leave partial changes; review your diff.

```sh
pnpm exec isox migrate --run-migrations=plans/upgrade.json
pnpm exec isox migrate --run-migrations --if-exists
```

Plan paths are relative to the workspace root, including when called from a
nested directory. `--if-exists` skips a missing plan; it does not ignore invalid
plans or failed scripts. This upgrades Isox packages; conversion from Nx is
covered in the [Nx migration guide](/docs/nx-migration).

To add migrations to a plugin, see [publishing migration scripts](/docs/plugin-migrations#publish-migration-scripts).

## Upgrade Google Cloud plugins from 0.1.0-alpha.0

The Cloud Run and Cloud Functions plugins now share the Isox release version.
An upgrade from the original standalone packages selects the published
`use-cloud-run-targets` and `use-functions-build` migrations when applicable.
If you install the packages directly using your package manager, save the
relevant entries below as `cloud-targets.json` and run
`pnpm exec isox migrate --run-migrations cloud-targets.json` at the workspace root.
Keep an entry only if its plugin is installed.

```json
{
  "migrations": [
    { "package": "@isox-sh/gcp-cloud-run", "name": "use-cloud-run-targets", "version": "0.1.0-alpha.1" },
    { "package": "@isox-sh/gcp-functions", "name": "use-functions-build", "version": "0.1.0-alpha.1" }
  ]
}
```

The Cloud Run migration applies to projects with a Cloud Run deploy or deploy-job
target. The Cloud Functions migration applies to projects with a Functions deploy
or serve target. The migrations retain explicit cache settings and enable caching
for compatible builds whose only declared output is `{projectRoot}/dist`.
For a migrated Functions build, set `main` in the function's package manifest
and align the declared build output with the TypeScript `outDir`.
See the [build configuration](/docs/plugin-registry/gcp-functions#build-and-deploy).
