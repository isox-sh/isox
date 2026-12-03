import { appendFile, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

import { runProcess } from '@isox-sh/core'
import { parse, stringify } from 'yaml'

import { versionPattern } from '../../../helpers/package-manifest'
import { canonical, existingFile, inside } from '../files'

import type { StandaloneManifest } from './runtime-package'
import type { ExecutorContext } from '@isox-sh/core'

interface LockEntry {
  resolution?: string
}

function exactDescriptors(lock: string, dependencies: Record<string, string>) {
  const entries = parse(lock) as Record<string, LockEntry>
  const resolutions = new Map(Object.values(entries).map(entry => [entry.resolution, entry]))
  const selectors = new Set(Object.keys(entries).flatMap(key => key.split(', ')))
  const aliases: Record<string, LockEntry> = {}

  // Runtime imports can come from an already installed transitive package.
  // Seed the exact descriptor with its existing resolution before Yarn prunes the lock.
  for (const [name, version] of Object.entries(dependencies)) {
    const selector = `${name}@npm:${version}`
    const entry = resolutions.get(selector)
    if (versionPattern.test(version) && entry && !selectors.has(selector)) {
      aliases[selector] = entry
    }
  }

  return aliases
}

interface YarnConfig {
  nodeLinker?: string
  yarnPath?: string
  cacheFolder?: string
  compressionLevel?: number | 'mixed'
  enableScripts?: boolean
  enableGlobalCache?: boolean
}

export async function writeYarnLock(
  output: string,
  manifest: StandaloneManifest,
  context: ExecutorContext,
) {
  if (!/^yarn@4\./.test(manifest.packageManager ?? '')) {
    throw new Error('Standalone Yarn packages require a pinned Yarn 4 packageManager.')
  }

  const root = context.workspaceRoot
  const configPath = join(root, '.yarnrc.yml')
  const config = await existingFile(configPath)
    ? parse(await readFile(configPath, 'utf8')) as YarnConfig | null
    : undefined
  if (config?.nodeLinker && config.nodeLinker !== 'node-modules') {
    throw new Error('Standalone Yarn packages require nodeLinker: node-modules.')
  }

  const lock = join(output, 'yarn.lock')
  const sourceLock = await readFile(join(root, 'yarn.lock'), 'utf8')
  await writeFile(lock, sourceLock, { flag: 'wx' })
  const aliases = exactDescriptors(sourceLock, {
    ...manifest.dependencies,
    ...manifest.optionalDependencies
  })
  if (Object.keys(aliases).length) {
    await appendFile(lock, '\n' + stringify(aliases, {
      aliasDuplicateObjects: false,
      lineWidth: 0
    }))
  }

  // Carry only the runtime install configuration. Credentials and workspace paths stay behind.
  const configFile = join(output, '.yarnrc.yml')
  await writeFile(configFile, stringify({
    nodeLinker: 'node-modules',
    compressionLevel: config?.compressionLevel,
    enableGlobalCache: config?.enableGlobalCache,
    enableScripts: config?.enableScripts
  }), { flag: 'wx' })

  const yarnPath = typeof config?.yarnPath === 'string'
    ? await canonical(resolve(root, config.yarnPath))
    : undefined
  if (yarnPath && !inside(root, yarnPath)) {
    throw new Error('The Yarn executable must be inside the workspace.')
  }

  const configuredCache = resolve(root, config?.cacheFolder ?? '.yarn/cache')
  const cacheFolder = process.env['YARN_CACHE_FOLDER'] ?? configuredCache
  const result = await runProcess(
    yarnPath ? process.execPath : 'corepack',
    [yarnPath ?? 'yarn', 'install', '--mode=update-lockfile'],
    {
      cwd: output,
      signal: context.signal,
      env: {
        ...process.env,
        COREPACK_ENABLE_NETWORK: '0',
        YARN_ENABLE_NETWORK: '0',
        YARN_ENABLE_SCRIPTS: '0',
        // Pruning uses the installed workspace lockfile. Hardened mode needs registry access.
        YARN_ENABLE_HARDENED_MODE: '0',
        YARN_INSTALL_STATE_PATH: join(output, 'yarn-install-state.gz'),
        ...(config?.enableGlobalCache === false && (inside(root, cacheFolder) || process.env['YARN_CACHE_FOLDER']) ? {
          YARN_ENABLE_GLOBAL_CACHE: '0',
          YARN_CACHE_FOLDER: cacheFolder,
          YARN_ENABLE_IMMUTABLE_CACHE: '1'
        } : {})
      }
    },
  )
  if (!result.success) {
    throw new Error('Could not prune the workspace Yarn lockfile offline. Run the workspace install and ensure the runtime dependencies are locked.')
  }

  const lockContent = await readFile(lock)
  const entries = parse(lockContent.toString()) as Record<string, LockEntry>
  for (const { resolution } of Object.values(entries)) {
    if (resolution && resolution !== `${manifest.name}@workspace:.`
      && (/@(?:workspace|file|link|portal|exec):/.test(resolution)
        || (resolution.includes('@patch:') && !resolution.includes('builtin<')))) {
      throw new Error(`The standalone lockfile retains a local package: ${resolution}.`)
    }
  }

  return [
    {
      name: 'yarn.lock',
      content: lockContent
    },
    {
      name: '.yarnrc.yml',
      content: await readFile(configFile)
    },
  ]
}
