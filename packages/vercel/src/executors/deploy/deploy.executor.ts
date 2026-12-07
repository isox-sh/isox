import { join } from 'node:path'

import { booleanFlag, commandArgs, defineExecutor, flag } from '@isox-sh/plugin'

import { prepareVercel } from '../run'

import type { VercelOptions } from '../run'

export interface DeployOptions extends VercelOptions {
  regions?: string
  archive?: 'tgz'
}

export default defineExecutor<DeployOptions>({
  schema: join(__dirname, 'deploy.schema.json'),
  execute(options, context) {
    const vercel = prepareVercel(options, context)

    return vercel.run(commandArgs(
      'deploy',
      '--prebuilt',
      booleanFlag('prod', vercel.deployment === 'production'),
      flag('regions', options.regions),
      flag('archive', options.archive),
    ))
  }
})
