import { join } from 'node:path'

import { booleanFlag, commandArgs, defineExecutor } from '@isox-sh/plugin'

import { prepareVercel } from '../run'
import { prepareBuildConfig, withBuildConfig } from './config'

import type { VercelOptions } from '../run'

export interface BuildOptions extends VercelOptions {
  buildTarget?: string
  framework?: string
  outputPath?: string
  envVars?: Record<string, string>
  pull?: boolean
}

export default defineExecutor<BuildOptions>({
  schema: join(__dirname, 'build.schema.json'),
  async execute(options, context) {
    const vercel = prepareVercel(options, context)
    const { config, env } = await prepareBuildConfig(options, context, vercel.configFile)

    if (options.pull ?? Boolean(vercel.projectId)) {
      const result = await vercel.run(['pull', '--yes', `--environment=${vercel.deployment}`])
      if (!result.success) {
        return result
      }
    }

    const args = commandArgs('build', booleanFlag('prod', vercel.deployment === 'production'))
    const build = (localConfig?: string) => vercel.run(args, { config: localConfig, env })

    return config ? withBuildConfig(config, build) : build()
  }
})
