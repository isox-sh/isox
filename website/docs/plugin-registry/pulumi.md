---
title: "Pulumi"
description: "Scaffold Pulumi projects and manage stacks with Isox targets."
icon: "layer-group"
---

Use `@isox-sh/pulumi` to manage Pulumi stacks from an
[Isox workspace](/docs/getting-started). Install the
[Pulumi CLI](https://www.pulumi.com/docs/iac/download-install/) on your PATH
and sign in to your backend.

## Scaffold an infrastructure project

```sh
npm install --save-dev @isox-sh/pulumi@alpha
npx isox init @isox-sh/pulumi infrastructure --provider=aws
```

Use `aws`, `azure`, or `gcp` to select a TypeScript template, or omit
`--provider` for the generic TypeScript template. Inside the generated
directory, run `pulumi install` and create or select a stack. For a stack named
`staging`, run the following commands from the Isox workspace root.

```sh
npx isox preview infrastructure --stack=staging
npx isox up infrastructure --stack=staging
```

## Manage an existing stack

Add targets to your Pulumi project's `project.json` using the executor IDs
below. They run in the Isox project directory by default. Set `root` to the
workspace-relative directory containing `Pulumi.yaml` if it lives elsewhere.

| Executor | What it does |
| --- | --- |
| `@isox-sh/pulumi:preview` | Preview stack changes. Set `expectNoChanges` to fail when changes are proposed. |
| `@isox-sh/pulumi:up` | Apply stack changes. Supports `yes`, `skipPreview`, and `suppressOutputs`. |
| `@isox-sh/pulumi:refresh` | Reconcile stack state with the provider. Supports `yes` and `skipPreview`. |
| `@isox-sh/pulumi:import` | Import an existing resource. Set `target` to its type token, and provide `name` and `id`. |
| `@isox-sh/pulumi:config` | List, get, set, or remove configuration values. Set `action` to select the operation. |

All executors accept `stack`. For example, set the AWS region on the selected
stack with the generated `config` target.

```sh
npx isox config infrastructure --stack=staging --action=set --name=aws:region --value=eu-west-1
```

Use [JSON overrides](/docs/cli#executor-option-overrides) for values that must
remain strings, including numeric-looking or empty configuration values.

## Google Cloud resource helpers

Pulumi programs can import resource helpers from `@isox-sh/pulumi/gcp`.
Install the package and its `@pulumi/gcp` and `@pulumi/pulumi` peers in the
project that runs the stack. The helpers cover Cloud Storage, IAM, DNS,
service accounts, and GitHub Actions workload identity, among other services.

See the [package README](https://github.com/isox-sh/plugins/tree/main/packages/pulumi)
for executor options and resource examples.
