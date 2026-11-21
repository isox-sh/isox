import { join } from 'node:path'

import { defineExecutor } from '@isox-sh/plugin'

import { runRspack } from '../run'

import type { RspackOptions } from '../run'

interface ServeOptions extends RspackOptions {
  port?: number
}

export default defineExecutor<ServeOptions>({
  schema: join(__dirname, 'serve.schema.json'),
  async execute(options, context) {
    const args = options.port === undefined ? [] : ['--port', String(options.port)]

    return runRspack('dev', options, context, args)
  }
})
