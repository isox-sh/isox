import { resolve } from 'node:path'

import { resolvePackageBin } from '@isox-sh/plugin'

export interface PlaywrightOptions {
  configFile?: string
  shard?: string
}

export async function testArgs(options: PlaywrightOptions, workspaceRoot: string, projectRoot: string): Promise<string[]> {
  const cli = await resolvePackageBin('@playwright/test', projectRoot, 'playwright')
  const args = [cli, 'test']
  if (options.configFile !== undefined) {
    args.push('--config', resolve(workspaceRoot, options.configFile))
  }

  return args
}

export function validateShardIndex(shard: string): void {
  const [current, total] = shard.split('/').map(Number)
  if (!Number.isSafeInteger(total) || current > total) {
    throw new Error('Playwright shard index must be within the shard count.')
  }
}
