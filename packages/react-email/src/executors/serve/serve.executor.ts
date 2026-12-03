import { join } from 'node:path'

import { defineExecutor } from '@isox-sh/plugin'

import { runReactEmail, templateDirectory } from '../react-email'

export interface ServeOptions {
  directory?: string
  port?: number | string
}

export default defineExecutor<ServeOptions>({
  schema: join(__dirname, 'serve.schema.json'),
  execute(options, context) {
    const args = ['--dir', templateDirectory(options.directory, context)]

    if (options.port !== undefined) {
      const port = Number(options.port)

      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error('React Email port must be an integer from 1 to 65535.')
      }

      args.push('--port', String(port))
    }

    return runReactEmail('dev', args, context)
  }
})
