import { join } from 'node:path'

import { runProcess } from '@isox-sh/core'
import { defineExecutor } from '@isox-sh/plugin'

import { testArgs, validateShardIndex } from './options'

import type { PlaywrightOptions } from './options'

export default defineExecutor<PlaywrightOptions>({
  schema: join(__dirname, 'test.schema.json'),
  async execute(options, context) {
    const args = await testArgs(options, context.workspaceRoot, context.projectRoot)
    if (options.shard !== undefined) {
      validateShardIndex(options.shard)
      args.push(`--shard=${options.shard}`)
    }

    return runProcess(process.execPath, args, {
      cwd: context.projectRoot,
      signal: context.signal,
      output: 'pipe'
    })
  }
})
