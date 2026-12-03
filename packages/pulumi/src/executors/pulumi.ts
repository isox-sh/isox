import { resolve } from 'node:path'

import { runProcess } from '@isox-sh/core'
import { commandArgs, flag } from '@isox-sh/plugin'

import type { ExecutorContext, ExecutorResult } from '@isox-sh/core'

export interface StackOptions {
  root?: string
  stack?: string
}

export function runPulumi(
  args: string[],
  { root, stack }: StackOptions,
  { projectRoot, workspaceRoot, signal }: ExecutorContext,
  positionals: string[] = []
): Promise<ExecutorResult> {
  const cwd = root === undefined ? projectRoot : resolve(workspaceRoot, root)
  const cliArgs = commandArgs(...args, flag('stack', stack))
  if (positionals.length > 0) {
    cliArgs.push('--', ...positionals)
  }

  return runProcess('pulumi', cliArgs, {
    cwd,
    signal
  })
}
