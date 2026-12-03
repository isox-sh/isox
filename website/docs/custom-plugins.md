---
title: "Build Isox plugins"
description: "Start with a working executor, then add generators, migrations, and tests."
sidebarTitle: "Overview"
icon: "puzzle-piece"
---

A plugin is an npm package that adds executors, generators, or migrations to
Isox. Include only the capabilities you need.

<Card title="Create your first plugin" icon="hammer" href="/docs/plugin-quickstart">
  Build a working executor, install it locally, and run it from an Isox target.
</Card>

## Choose a capability

| I want to… | Build | Example |
| --- | --- | --- |
| Run a tool from a project target | [An executor](/docs/custom-executors) | Build, lint, or deploy |
| Create a project or configure an existing one | [A generator](/docs/plugin-generators) | Scaffold a library or add a test target |
| Update configuration when a plugin is upgraded | [A migration](/docs/plugin-migrations) | Rename an option in existing projects |

## Build, test, and share

1. Start with the guide for your capability. Use [the executor quickstart](/docs/plugin-quickstart), the [generator guide](/docs/plugin-generators), or the [migration guide](/docs/plugin-migrations).
2. [Package the plugin](/docs/plugin-packaging) with its registries and compiled files.
3. [Test the installed package](/docs/plugin-testing) through the Isox CLI.
4. [Submit the package to the Plugin Registry](/docs/submit-plugin) once it is published.

Use [plugin helpers](/docs/plugin-helpers) for logging and configuration edits,
and the [Core API](/docs/core-api) for workspace discovery and execution.

Find existing integrations in the [Plugin Registry](/docs/plugin-registry).
