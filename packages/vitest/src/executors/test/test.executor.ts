import { join, resolve } from 'node:path'

import { defineExecutor, runPackageBin } from '@isox-sh/plugin'

export interface VitestOptions {
  /** Optional Vitest config path, relative to the workspace root. */
  configFile?: string
}

export default defineExecutor<VitestOptions>({
  schema: join(__dirname, 'test.schema.json'),
  async execute(options, context) {
    const args = ['run', '--root', context.projectRoot]

    if (options.configFile !== undefined) {
      args.push('--config', resolve(context.workspaceRoot, options.configFile))
    }

    context.logger.debug(`Running Vitest in ${context.projectRoot}`)

    return runPackageBin('vitest', args, {
      resolveFrom: __dirname,
      cwd: context.projectRoot,
      signal: context.signal,
      output: 'pipe'
    })
  }
})
