import { join } from 'node:path'

import { booleanFlag, commandArgs, defineExecutor } from '@isox-sh/plugin'

import { runPulumi } from '../pulumi'

import type { StackOptions } from '../pulumi'

export interface ConfigOptions extends StackOptions {
  action?: 'list' | 'get' | 'set' | 'remove' | 'rm'
  name?: string
  value?: string
  path?: boolean
  secret?: boolean
  showSecrets?: boolean
}

export default defineExecutor<ConfigOptions>({
  schema: join(__dirname, 'config.schema.json'),
  execute(options, context) {
    const { action = 'list', name, value, path, secret, showSecrets } = options
    if (action === 'list') {
      const args = commandArgs('config', booleanFlag('show-secrets', showSecrets))

      return runPulumi(args, options, context)
    }

    const args = commandArgs('config', action, booleanFlag('path', path), booleanFlag('secret', secret))

    return runPulumi(args, options, context, commandArgs(name, value))
  }
})
