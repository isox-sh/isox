import { join } from 'node:path'

import { booleanFlag, commandArgs, defineExecutor } from '@isox-sh/plugin'

import { runPulumi } from '../pulumi'

import type { StackOptions } from '../pulumi'

export interface PreviewOptions extends StackOptions {
  expectNoChanges?: boolean
}

export default defineExecutor<PreviewOptions>({
  schema: join(__dirname, 'preview.schema.json'),
  execute(options, context) {
    const args = commandArgs(
      'preview', '--diff', '--suppress-progress', booleanFlag('expect-no-changes', options.expectNoChanges)
    )

    return runPulumi(args, options, context)
  }
})
