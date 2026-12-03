import { resolve } from 'node:path'

import { booleanFlag, commandArgs, flag, runPackageBin } from '@isox-sh/plugin'

import type { ExecutorContext } from '@isox-sh/core'

export interface VercelOptions {
  projectId?: string
  orgId?: string
  deployment?: 'preview' | 'production'
  config?: string
  debug?: boolean
}

interface RunOptions {
  config?: string
  env?: NodeJS.ProcessEnv
}

export function prepareVercel(options: VercelOptions, context: ExecutorContext) {
  const projectId = options.projectId ?? process.env.VERCEL_PROJECT_ID
  const orgId = options.orgId ?? process.env.VERCEL_ORG_ID
  if (Boolean(projectId) !== Boolean(orgId)) {
    throw new Error('Vercel requires both projectId and orgId when selecting a project by ID.')
  }

  const deployment = options.deployment ?? (context.configurationName === 'production' ? 'production' : 'preview')
  const configFile = options.config ? resolve(context.workspaceRoot, options.config) : undefined
  const debug = booleanFlag('debug', options.debug ?? context.verbose)

  return {
    projectId,
    deployment,
    configFile,
    run(args: string[], { config = configFile, env }: RunOptions = {}) {
      return runPackageBin('vercel', commandArgs(...args, debug, flag('local-config', config)), {
        cwd: context.projectRoot,
        signal: context.signal,
        env: {
          ...process.env,
          ...env,
          VERCEL_TOKEN: process.env.VERCEL_TOKEN || env?.VERCEL_TOKEN,
          VERCEL_ORG_ID: orgId,
          VERCEL_PROJECT_ID: projectId,
        },
        output: 'pipe'
      })
    }
  }
}
