import { join } from 'node:path'

import { booleanFlag, commandArgs, defineExecutor } from '@isox-sh/plugin'

import { runPulumi } from '../pulumi'

import type { StackOptions } from '../pulumi'

export interface RefreshOptions extends StackOptions {
  skipPreview?: boolean
  yes?: boolean
}

export default defineExecutor<RefreshOptions>({
  schema: join(__dirname, 'refresh.schema.json'),
  execute(options, context) {
    const args = commandArgs(
      'refresh', '--suppress-progress', booleanFlag('skip-preview', options.skipPreview), booleanFlag('yes', options.yes)
    )

    return runPulumi(args, options, context)
  }
})
