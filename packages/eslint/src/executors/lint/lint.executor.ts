import { join, resolve } from 'node:path'

import { defineExecutor, runPackageBin } from '@isox-sh/plugin'

import { defaultLintInputs } from '../../cache-inputs'

export interface EslintOptions {
  /** Files, directories, or globs relative to the workspace root. Defaults to the project root. */
  lintFilePatterns?: string[]
  /** Configuration path relative to the workspace root, or absolute. */
  configFile?: string
  fix?: boolean
  /** Maximum allowed warnings; -1 allows unlimited warnings. Defaults to zero. */
  maxWarnings?: number
}

const lint = defineExecutor<EslintOptions>({
  schema: join(__dirname, 'lint.schema.json'),
  async execute(options, context) {
    const args = [`--max-warnings=${options.maxWarnings}`]

    // stdout is piped through Isox; preserve the invoking terminal's color behavior.
    if (process.stdout.isTTY && !process.env.NO_COLOR && process.env.TERM !== 'dumb' && process.env.FORCE_COLOR !== '0') {
      args.push('--color')
    }

    if (options.configFile !== undefined) {
      args.push('--config', resolve(context.workspaceRoot, options.configFile))
    }

    if (options.fix) {
      args.push('--fix')
    }

    args.push('--', ...(options.lintFilePatterns ?? [context.projectRoot]))

    context.logger.debug(`Running ESLint for ${context.projectRoot}`)

    return runPackageBin('eslint', args, {
      resolveFrom: __dirname,
      cwd: context.workspaceRoot,
      signal: context.signal,
      output: 'pipe'
    })
  }
})

lint.shouldCache = (options, { command }) => {
  if (options.configFile === undefined && options.lintFilePatterns === undefined) {
    return true
  }

  return command.inputs?.some(input => typeof input === 'string'
    && !input.startsWith('!') && !input.startsWith('^') && !defaultLintInputs.includes(input)) ?? false
}

export default lint
