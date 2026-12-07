import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { readJson } from './read-json'

const lockfiles = {
  npm: ['npm-shrinkwrap.json', 'package-lock.json'],
  pnpm: ['pnpm-lock.yaml'],
  yarn: ['yarn.lock'],
  bun: ['bun.lock', 'bun.lockb']
} as const

export type PackageManager = keyof typeof lockfiles

interface PackageManagerManifest {
  packageManager?: string
  devEngines?: DevelopmentEngines
}

interface DevelopmentEngines {
  packageManager?: PackageManagerEngine | PackageManagerEngine[]
}

interface PackageManagerEngine {
  name: string
}

function supported(name: string): name is PackageManager {
  return Object.hasOwn(lockfiles, name)
}

/** Prefer the workspace declaration over lockfile detection. */
export async function detectPackageManager(directory: string): Promise<PackageManager> {
  const manifest = await readJson<PackageManagerManifest>('package.json', { projectRoot: directory }).catch(error => {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return undefined
    }

    throw error
  })
  const declared = manifest?.packageManager?.split('@')[0]
  if (declared) {
    if (!supported(declared)) {
      throw new Error(`Unsupported package manager: ${declared}. Use npm, pnpm, Yarn, or Bun.`)
    }

    return declared
  }

  const engines = manifest?.devEngines?.packageManager ?? []
  const names = [...new Set([engines].flat().map(engine => engine?.name).filter(Boolean))]
  const candidates = names.length ? names : Object.keys(lockfiles)
  const managers = candidates.filter(supported)
  if (names.length && !managers.length) {
    throw new Error('Declare npm, pnpm, Yarn, or Bun in devEngines.packageManager.')
  }

  if (names.length && managers.length === 1) {
    return managers[0]
  }

  const detected = managers.filter(name => lockfiles[name].some(file => existsSync(join(directory, file))))
  if (detected.length > 1 || (names.length && !detected.length)) {
    throw new Error('Set packageManager in the workspace package.json to select a package manager.')
  }

  return detected[0] ?? 'npm'
}
