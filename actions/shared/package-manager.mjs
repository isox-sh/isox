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
  const declared = manifest.packageManager?.split('@')[0] || manifest.devEngines?.packageManager?.name

  if (declared) {
    if (!Object.hasOwn(lockfiles, declared)) {
      throw new Error('Use npm, pnpm, or Yarn in package.json for Isox workflows.')
    }

    return { name: declared }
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
