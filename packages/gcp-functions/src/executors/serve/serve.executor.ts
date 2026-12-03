import { delimiter, join, resolve } from 'node:path'

import { commandArgs, defineExecutor, flag, requireDirectory, resolveTarget, runPackageBin } from '@isox-sh/plugin'

import { frameworkPackage, requiredString, sourcePath } from '../../function-options'

export interface ServeOptions {
  source?: string
  entryPoint?: string
  signatureType?: 'http' | 'cloudevent'
  port?: number
}

export default defineExecutor<ServeOptions>({
  schema: join(__dirname, 'serve.schema.json'),
  async execute(options, context) {
    const deploy = Object.hasOwn(context.project.targets ?? {}, 'deploy')
      ? resolveTarget('deploy', context, { includeOutputs: false }).options
      : {}

    const source = sourcePath(options.source, context)
    await requireDirectory(source, 'Function source')

    const entryPoint = options.entryPoint ?? requiredString(deploy.entryPoint ?? deploy.functionName ?? context.projectName, 'entryPoint')
    const isHttp = deploy.trigger === undefined || deploy.trigger === 'http'
    const signatureType = options.signatureType ?? (isHttp ? 'http' : 'cloudevent')
    // Builds outside the project can still use its installed CommonJS dependencies.
    const env = {
      ...process.env,
      NODE_PATH: [resolve(context.projectRoot, 'node_modules'), process.env.NODE_PATH].filter(Boolean).join(delimiter)
    }

    return runPackageBin(frameworkPackage, commandArgs(
      `--source=${source}`,
      `--target=${entryPoint}`,
      `--signature-type=${signatureType}`,
      flag('port', options.port)
    ), {
      bin: 'functions-framework',
      cwd: context.projectRoot,
      signal: context.signal,
      env
    })
  }
})
