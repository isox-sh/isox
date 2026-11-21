# @isox-sh/plugin

Authoring helpers for native Isox plugins. Use this package with the same Isox
release as your CLI.

## Run an installed Node.js tool

```ts
import { runPackageBin } from '@isox-sh/plugin'

await runPackageBin('react-email', ['dev', '--port', '3000'], {
  bin: 'email',
  cwd: context.projectRoot,
  signal: context.signal
})
```

By default, package resolution starts in `cwd` and the bin name is the unscoped
package name. Set `resolveFrom` when the tool is installed with the plugin or at
another workspace location. Use `resolvePackageBin(packageName, directory, bin?)`
to get the entry point separately. `runPackageBin` runs JavaScript entry points
through the current Node.js executable and forwards Isox process options.

## Resolve another target

`resolveTarget(reference, context)` accepts `target`, `project:target`, or
`project:target:configuration`. An explicit configuration takes precedence,
then the caller's configuration if the target provides it, then the target's
default. The result includes the project, target definition, effective options,
and absolute paths for declared outputs. Omit `configurationName` from the
context to use only explicit and default configurations. Pass
`{ includeOutputs: false }` as the third argument to skip output expansion and
validation. Use target dependencies to schedule prerequisite builds.

## Validate executor options

```ts
import { defineExecutor } from '@isox-sh/plugin'

export default defineExecutor<{ port: number }>({
  schema: {
    type: 'object',
    additionalProperties: false,
    properties: { port: { type: 'integer', default: 3000, minimum: 1, maximum: 65535 } }
  },
  execute({ port }, { logger }) {
    logger.info(`Port ${port}`)
    return { success: true }
  }
})
```

Register the exported function in your plugin's executor manifest. The runner
validates a copy of the merged options and applies defaults before task cache
lookup. Top-level string values for properties typed as boolean, integer, or
number are parsed as JSON primitives, so flags such as `--port=3000` work.
String properties retain their values. Use `--options` for structured options.
Pass an absolute schema file path to reuse the JSON Schema from your manifest.
The generic describes the options your handler receives and should match the
JSON Schema. Direct calls also validate a copy and apply defaults. Pass typed
values to direct calls. Invalid options reject the call with a schema error.

## Build command arguments and check paths

Use `flag(name, value)` for `--name=value` and `booleanFlag(name, value)`
for flags enabled by a boolean. Pass `{ negatable: true }` when the command
accepts `--no-name` for an explicit false value. Use `commandArgs(...args)`
to omit absent and disabled arguments while preserving literal strings.

Use `await requireDirectory(path, label?)` to check an existing directory.
Resolve relative paths against the appropriate workspace or project directory first.
