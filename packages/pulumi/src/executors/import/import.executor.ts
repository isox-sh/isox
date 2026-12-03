import { join } from 'node:path'

import { booleanFlag, commandArgs, defineExecutor, flag } from '@isox-sh/plugin'

import { runPulumi } from '../pulumi'

import type { StackOptions } from '../pulumi'

export interface ImportOptions extends StackOptions {
  target: string
  name: string
  id: string
  parent?: string
  yes?: boolean
}

export default defineExecutor<ImportOptions>({
  schema: join(__dirname, 'import.schema.json'),
  execute(options, context) {
    const { target, name, id, parent, yes } = options
    const args = commandArgs(
      'import', '--suppress-progress', flag('parent', parent?.startsWith('urn:pulumi:') ? `parent=${parent}` : parent), booleanFlag('yes', yes)
    )

    return runPulumi(args, options, context, [target, name, id])
  }
})
