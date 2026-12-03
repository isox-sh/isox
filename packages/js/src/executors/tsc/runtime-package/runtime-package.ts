import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

import { optionalManifest, versionPattern } from '../../../helpers/package-manifest'
import { inside } from '../files'

import type { Manifest } from '../../../helpers/package-manifest'

const fields = ['dependencies', 'optionalDependencies', 'peerDependencies', 'devDependencies'] as const
const local = /^(?:workspace|file|link|portal|exec|patch):/
type Dependencies = Record<string, string>

function dependency(manifest: Manifest | undefined, name: string): string | undefined {
  for (const field of fields) {
    const value = manifest?.[field]
    if (value && typeof value === 'object' && !Array.isArray(value) && typeof value[name] === 'string') {
      return value[name]
    }
  }
}

function installedVersion(name: string, from: string, root: string): string | undefined {
  const require = createRequire(from)
  // Package exports can hide package.json, so look up the package on the Node search path.
  for (const directory of (require.resolve.paths(name) ?? []).filter(path => inside(root, path))) {
    try {
      return require(join(directory, name, 'package.json')).version
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'MODULE_NOT_FOUND') {
        throw error
      }
    }
  }
}

interface StandaloneMetadata {
  name: string
  packageManager?: string
  dependencies: Dependencies
  optionalDependencies?: Dependencies
}

export type StandaloneManifest = Manifest & StandaloneMetadata

export interface RuntimePackage {
  require(name: string, from: string, fallback?: string): Promise<void>
  manifest(main: string, name: string): StandaloneManifest
}

export async function runtimePackage(root: string, project: string): Promise<RuntimePackage> {
  const manifests = new Map<string, Manifest | undefined>()
  const load = async (directory: string) => {
    if (!manifests.has(directory)) {
      manifests.set(directory, await optionalManifest(join(directory, 'package.json')))
    }

    return manifests.get(directory)
  }

  const workspace = await load(root)
  const manifest = await load(project)
  const versions = new Map<string, string | undefined>()
  const dependencies: Dependencies = Object.create(null)
  const optionalDependencies: Dependencies = Object.create(null)

  const add = (name: string, range: string, from: string, optional = false) => {
    if (local.test(range)
      || range.startsWith('.') || range.startsWith('/')
      || /^[A-Za-z]:[\\/]/.test(range)) {
      throw new Error(`Standalone dependency ${name} must use a registry version, received ${range}.`)
    }

    const version = installedVersion(name, from, root)
    const previous = dependencies[name] ?? optionalDependencies[name]
    const previousVersion = versions.get(name)
    if ((version && previousVersion && version !== previousVersion)
      || (previous !== undefined && previous !== range && (!version || !previousVersion))) {
      throw new Error(`Incompatible standalone dependency ranges for ${name}: ${previous} and ${range}.`)
    }

    if (optional && dependencies[name] === undefined) {
      optionalDependencies[name] = previous ?? range
    } else {
      dependencies[name] = previous ?? range
      delete optionalDependencies[name]
    }

    versions.set(name, version ?? previousVersion)
  }

  for (const field of ['dependencies', 'optionalDependencies'] as const) {
    const values = manifest?.[field]
    if (values && typeof values === 'object' && !Array.isArray(values)) {
      for (const [name, range] of Object.entries(values)) {
        // Workspace sources are included by following imports. Never publish their workspace links.
        if (typeof range === 'string' && !range.startsWith('workspace:')) {
          add(name, range, join(project, 'package.json'), field === 'optionalDependencies')
        }
      }
    }
  }

  return {
    async require(name: string, from: string, fallback?: string) {
      let range: string | undefined
      for (let directory = dirname(from); inside(root, directory); directory = dirname(directory)) {
        range = dependency(await load(directory), name)
        if (range !== undefined || directory === root) {
          break
        }
      }

      const installed = installedVersion(name, from, root)
      range ??= installed && versionPattern.test(installed) ? installed : fallback
      if (range === undefined) {
        throw new Error(`Declare runtime dependency ${name} for ${from} in a package.json.`)
      }

      add(name, range, from)
    },
    manifest(main: string, name: string) {
      const packageManager = workspace?.packageManager
      const resolutions = workspace?.resolutions

      return {
        name: typeof manifest?.name === 'string' ? manifest.name : name,
        version: typeof manifest?.version === 'string' ? manifest.version : '0.0.0',
        private: true,
        type: 'commonjs',
        main: `./${main}`,
        dependencies: Object.fromEntries(Object.entries(dependencies).sort(([a], [b]) => a.localeCompare(b))),
        ...(Object.keys(optionalDependencies).length ? { optionalDependencies } : {}),
        ...(typeof packageManager === 'string' ? { packageManager } : {}),
        ...(resolutions && typeof resolutions === 'object' && !Array.isArray(resolutions)
          && typeof packageManager === 'string' && packageManager.startsWith('yarn@') ? { resolutions } : {}),
      }
    }
  }
}
