import { join } from 'node:path'

import { defineExecutor } from '@isox-sh/plugin'

import { bundlerArgs, runNext } from '../run'

import type { BuildOptions } from '../run'

export default defineExecutor<BuildOptions>({
  schema: join(__dirname, 'build.schema.json'),
  async execute(options, context) {
    return runNext('build', bundlerArgs(options), context)
  }
})
