import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'

import { findPackageManagerLockfile } from '../shared/package-manager.mjs'
import { actionMain, packageManagerCommand, setOutput } from '../shared/runtime.mjs'

export function dependencyCache(cwd, name) {
  const lockfile = findPackageManagerLockfile(cwd, name)

  if (!lockfile) {
    return
  }

  const run = args => {
    const invocation = packageManagerCommand(name, args)

    return execFileSync(invocation.command, invocation.args, {
      cwd,
      encoding: 'utf8'
    }).trim()
  }

  const version = run(['--version'])
  const commands = {
    npm: ['config', 'get', 'cache'],
    pnpm: ['store', 'path', '--silent'],
    yarn: version.startsWith('1.') ? ['cache', 'dir'] : ['config', 'get', 'cacheFolder']
  }
  const path = run(commands[name])

  if (!isAbsolute(path) || /[\r\n]/.test(path)) {
    throw new Error(`Could not determine the ${name} cache directory.`)
  }

  const hash = createHash('sha256').update(readFileSync(join(cwd, lockfile))).digest('hex')

  return {
    path,
    key: `isox-dependencies-v1-${process.platform}-${process.arch}-${name}-${version}-${hash}`
  }
}

actionMain(import.meta.url, () => {
  const cache = dependencyCache(process.cwd(), process.env.ISOX_PACKAGE_MANAGER)

  if (cache) {
    setOutput('path', cache.path)
    setOutput('key', cache.key)
  }
})
