import { join } from 'node:path'

import { defineExecutor } from '@isox-sh/plugin'

import { runRspack } from '../run'

import type { RspackOptions } from '../run'

export default defineExecutor<RspackOptions>({
  schema: join(__dirname, 'build.schema.json'),
  async execute(options, context) {
    return runRspack('build', options, context)
  }
})
