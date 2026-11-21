import { resolve } from 'node:path'

import { assertReleaseAllowed } from '../../scripts/release.mjs'
import { actionMain, booleanInput, cliContext, input, runCli } from '../shared/runtime.mjs'

export async function main() {
  const channel = input('channel', 'alpha')
  const dryRun = booleanInput('dryRun', true)
  const tag = channel === 'stable' ? 'latest' : channel

  if (!['alpha', 'beta', 'stable'].includes(channel)) {
    throw new Error('Release channel must be alpha, beta, or stable.')
  }

  assertReleaseAllowed(tag, dryRun)

  const context = cliContext()
  process.env.ISOX_RELEASE_SCRIPT = resolve(import.meta.dirname, '../../scripts/release.mjs')

  await runCli(context, [
    'run', input('versionTarget', 'workspace:version'),
    '--config', input('configuration', 'production'),
    ...(channel === 'stable' ? [] : [`--preid=${channel}`]),
    '--options', JSON.stringify({ dryRun })
  ])
}

actionMain(import.meta.url, main)
