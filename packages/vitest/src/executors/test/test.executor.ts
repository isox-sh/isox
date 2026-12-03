import { join, resolve } from 'node:path'

import { defineExecutor, runPackageBin } from '@isox-sh/plugin'

export interface VitestOptions {
  /** Optional Vitest config path, relative to the workspace root. */
  configFile?: string
  /** Vitest path filters, absolute or relative to the project root. */
  runTestsByPath?: string | string[]
}

export default defineExecutor<VitestOptions>({
  schema: join(__dirname, 'test.schema.json'),
  async execute(options, context) {
    const args = ['run', '--root', context.projectRoot]

    if (options.configFile !== undefined) {
      args.push('--config', resolve(context.workspaceRoot, options.configFile))
    }

    const paths = [options.runTestsByPath ?? []].flat()

    // Keep filenames starting with a dash from becoming CLI flags.
    args.push(...paths.map(path => path.startsWith('-') ? resolve(context.projectRoot, path) : path))

    context.logger.debug(`Running Vitest in ${context.projectRoot}`)

    return runPackageBin('vitest', args, {
      resolveFrom: __dirname,
      cwd: context.projectRoot,
      signal: context.signal,
      output: 'pipe'
    })
  }
})
