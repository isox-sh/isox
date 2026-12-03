import { resolve } from 'node:path'

import { runPackageBin } from '@isox-sh/plugin'

import type { ExecutorContext, ExecutorResult } from '@isox-sh/core'

export interface RspackOptions {
  configFile?: string
  mode?: 'development' | 'production' | 'none'
}

export function runRspack(
  command: 'build' | 'dev',
  options: RspackOptions,
  context: ExecutorContext,
  args: string[] = [],
): Promise<ExecutorResult> {
  if (options.configFile !== undefined) {
    args.push('--config', resolve(context.workspaceRoot, options.configFile))
  }

  if (options.mode !== undefined) {
    args.push('--mode', options.mode)
  }

  return runPackageBin('@rspack/cli', [command, ...args], {
    bin: 'rspack',
    resolveFrom: __dirname,
    cwd: context.projectRoot,
    signal: context.signal,
    output: 'pipe'
  })
}
