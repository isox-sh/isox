import { runPackageBin } from '@isox-sh/plugin'

import type { ExecutorContext, ExecutorResult } from '@isox-sh/core'

export interface BuildOptions {
  bundler?: 'turbopack' | 'webpack'
}

export interface ServerOptions {
  hostname?: string
  port?: number
}

export function bundlerArgs({ bundler }: BuildOptions): string[] {
  return bundler === undefined ? [] : [`--${bundler}`]
}

export function serverArgs({ hostname, port }: ServerOptions): string[] {
  const args: string[] = []

  if (hostname !== undefined) {
    args.push('--hostname', hostname)
  }

  if (port !== undefined) {
    args.push('--port', String(port))
  }

  return args
}

export async function runNext(
  command: 'build' | 'dev' | 'start',
  args: string[],
  context: ExecutorContext,
): Promise<ExecutorResult> {
  try {
    return await runPackageBin('next', [command, ...args], {
      cwd: context.projectRoot,
      signal: context.signal,
      output: 'pipe'
    })
  } catch (error) {
    const cause = (error as Error).cause as NodeJS.ErrnoException | undefined
    if (cause?.code !== 'MODULE_NOT_FOUND') {
      throw error
    }

    throw new Error('Next.js is missing. Install next, react, and react-dom in the project or workspace.', { cause: error })
  }
}
