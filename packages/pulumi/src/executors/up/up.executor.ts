import { join } from 'node:path'

import { booleanFlag, commandArgs, defineExecutor } from '@isox-sh/plugin'

import { runPulumi } from '../pulumi'

import type { StackOptions } from '../pulumi'

export interface UpOptions extends StackOptions {
  skipPreview?: boolean
  yes?: boolean
  suppressOutputs?: boolean
  json?: boolean
  debug?: boolean
}

export default defineExecutor<UpOptions>({
  schema: join(__dirname, 'up.schema.json'),
  execute(options, context) {
    const args = commandArgs(
      'up', '--suppress-progress', booleanFlag('skip-preview', options.skipPreview), booleanFlag('yes', options.yes), booleanFlag('suppress-outputs', options.suppressOutputs), booleanFlag('json', options.json), booleanFlag('debug', options.debug)
    )

    return runPulumi(args, options, context)
  }
})
