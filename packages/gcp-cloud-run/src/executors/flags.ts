import { resolve } from 'node:path'

import { booleanFlag, commandArgs, flag } from '@isox-sh/plugin'

import type { CloudRunContainerOptions } from './options'

function listValue(values: string | string[] | undefined): string | undefined {
  if (!Array.isArray(values)) {
    return values
  }

  if (!values.length) {
    return undefined
  }

  if (values[0].startsWith('^') || values.some(value => value.includes(','))) {
    // A distinct final character prevents an overlap with the end of a value.
    let separator = '|!'
    while (values.some(value => value.includes(separator))) {
      separator = `|${separator}`
    }

    return `^${separator}^${values.join(separator)}`
  }

  return values.join(',')
}

export function assignments(values: Record<string, string> | string[] | undefined): string | undefined {
  if (values === undefined || Array.isArray(values)) {
    return listValue(values)
  }

  return listValue(Object.entries(values).map(([key, value]) => `${key}=${value}`))
}

export function volumeValue(value: string | undefined, key: 'name' | 'volume'): string | undefined {
  if (value === undefined || value.split(',', 1)[0].includes('=')) {
    return value
  }

  return `${key}=${value}`
}

export function containerFlags(
  options: CloudRunContainerOptions,
  workspaceRoot: string,
  ...serviceFlags: (string | undefined)[]
): string[] {
  const envVarsFile = options.envVarsFile && resolve(workspaceRoot, options.envVarsFile)

  return commandArgs(
    flag('container', options.container),
    flag('image', options.image),
    flag('args', listValue(options.args)),
    flag('command', listValue(options.command)),
    flag('cpu', options.cpu),
    flag('depends-on', listValue(options.dependsOn)),
    flag('memory', options.memory),
    ...serviceFlags,
    booleanFlag('clear-env-vars', options.clearEnvVars),
    flag('env-vars-file', envVarsFile),
    flag('set-env-vars', assignments(options.envVars)),
    flag('set-secrets', assignments(options.secrets)),
    flag('add-volume-mount', volumeValue(options.volumeMount, 'volume')),
  )
}
