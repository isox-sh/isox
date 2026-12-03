import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const lockfiles = {
  npm: ['npm-shrinkwrap.json', 'package-lock.json'],
  pnpm: ['pnpm-lock.yaml'],
  yarn: ['yarn.lock']
}

export function findPackageManagerLockfile(cwd, name) {
  return lockfiles[name].find(file => existsSync(join(cwd, file)))
}

export function detectPackageManager(cwd) {
  const manifestPath = join(cwd, 'package.json')
  const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {}
  const declared = manifest.packageManager?.split('@')[0]
  const devEngines = manifest.devEngines?.packageManager
  const declarations = declared
    ? [declared]
    : (Array.isArray(devEngines) ? devEngines : [devEngines]).map(engine => engine?.name).filter(Boolean)

  if (declarations.length) {
    const supported = [...new Set(declarations)].filter(name => Object.hasOwn(lockfiles, name))
    if (!supported.length) {
      throw new Error('Use npm, pnpm, or Yarn in package.json for Isox workflows.')
    }

    const candidates = supported.length === 1 ? supported : supported.filter(name => findPackageManagerLockfile(cwd, name))
    if (candidates.length !== 1) {
      throw new Error('Declared multiple package managers in devEngines. Set packageManager in package.json.')
    }

    return { name: candidates[0] }
  }

  const managers = Object.keys(lockfiles).filter(name => findPackageManagerLockfile(cwd, name))

  if (managers.length > 1) {
    throw new Error('Found lockfiles for multiple package managers. Set packageManager in package.json.')
  }

  const name = managers[0] || 'npm'

  if (name === 'yarn') {
    const lock = readFileSync(join(cwd, 'yarn.lock'), 'utf8')

    return {
      name,
      corepackFallback: /^# yarn lockfile v1\b/m.test(lock) ? 'yarn@1' : 'yarn@stable'
    }
  }

  return { name }
}
