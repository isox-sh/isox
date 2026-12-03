import { join } from 'node:path'

import { defineExecutor } from '@isox-sh/plugin'

import { bundlerArgs, runNext, serverArgs } from '../run'

import type { BuildOptions, ServerOptions } from '../run'

interface ServeOptions extends BuildOptions, ServerOptions {
  mode?: 'development' | 'production'
}

export default defineExecutor<ServeOptions>({
  schema: join(__dirname, 'serve.schema.json'),
  async execute(options, context) {
    if (options.mode === 'production') {
      return runNext('start', serverArgs(options), context)
    }

    return runNext('dev', [...bundlerArgs(options), ...serverArgs(options)], context)
  }
})
