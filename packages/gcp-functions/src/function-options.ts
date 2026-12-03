import { resolve } from 'node:path'

import { resolveTarget } from '@isox-sh/plugin'

import type { ExecutorContext } from '@isox-sh/core'

export const frameworkPackage = '@google-cloud/functions-framework'
export const frameworkVersion = '^5.0.2'

export function requiredString(value: unknown, option: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`Specify a non-empty "${option}" option.`)
  }

  return value
}

export function sourcePath(source: string | undefined, context: ExecutorContext): string {
  if (source !== undefined) {
    return resolve(context.workspaceRoot, source)
  }

  if (Object.hasOwn(context.project.targets ?? {}, 'build')) {
    const { options, outputs } = resolveTarget('build', context)

    if (options.outputPath !== undefined) {
      return resolve(context.workspaceRoot, requiredString(options.outputPath, 'build.options.outputPath'))
    }

    if (outputs.length === 1) {
      return outputs[0]
    }
  }

  throw new Error('Specify "source", set "build.options.outputPath", or declare one directory in "build.outputs".')
}
