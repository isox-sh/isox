import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { detectPackageManager, runProcess } from '@isox-sh/core'

import type { Manifest } from './package-manifest'
import type { PackageManager } from '@isox-sh/core'

const lockfiles = {
  npm: 'package-lock.json',
  pnpm: 'pnpm-lock.yaml',
  yarn: 'yarn.lock',
  bun: 'bun.lock'
} satisfies Record<PackageManager, string>

const installArgs = {
  npm: ['install', '--package-lock-only', '--package-lock=true', '--ignore-scripts', '--no-audit', '--no-fund', '--global=false', '--workspaces=false'],
  pnpm: ['install', '--lockfile-only', '--no-frozen-lockfile', '--ignore-scripts', '--ignore-workspace'],
  bun: ['install', '--lockfile-only', '--save-text-lockfile', '--ignore-scripts']
}

async function runManager(manager: PackageManager, args: string[], cwd: string, signal?: AbortSignal, onOutput?: (chunk: Buffer, stream: 'stdout' | 'stderr') => void) {
  // npm, pnpm, and Yarn may be .cmd launchers on Windows. The command contains only fixed arguments.
  const windowsShim = process.platform === 'win32' && manager !== 'bun'
  const result = await runProcess(
    windowsShim ? 'cmd.exe' : manager,
    windowsShim ? ['/d', '/c', [manager, ...args].join(' ')] : args,
    {
      cwd,
      signal,
      onOutput,
      env: {
        ...process.env,
        ...(manager === 'yarn' ? {
          YARN_ENABLE_SCRIPTS: '0',
          YARN_ENABLE_IMMUTABLE_INSTALLS: '0'
        } : {})
      }
    }
  )

  signal?.throwIfAborted()
  if (!result.success) {
    throw new Error(`Could not generate ${lockfiles[manager]} using ${manager}.`)
  }
}

async function yarnInstallArgs(cwd: string, signal?: AbortSignal) {
  let version = ''
  await runManager('yarn', ['--version'], cwd, signal, (chunk, stream) => {
    if (stream === 'stdout') {
      version += chunk.toString()
    }
  })

  return /^1\./.test(version.trim())
    ? ['install', '--ignore-scripts', '--non-interactive']
    : ['install', '--mode=update-lockfile']
}

function checkDependencies(manifest: Manifest) {
  let hasDependencies = false
  for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
    const dependencies = manifest[field]
    if (!dependencies || typeof dependencies !== 'object' || Array.isArray(dependencies)) {
      continue
    }

    for (const [name, range] of Object.entries(dependencies)) {
      hasDependencies = true
      if (typeof range === 'string' && /^(?:workspace:|file:|link:|portal:|exec:|patch:|\.{1,2}[/\\]|[/\\]|[a-z]:[/\\])/i.test(range.trim())) {
        throw new Error(`Cannot generate a standalone lockfile for local dependency ${name}@${range}.`)
      }
    }
  }

  return hasDependencies
}

/** Resolve the generated manifest in isolation so workspace files and installs stay intact. */
export async function generatePackageLockfile(manifest: Manifest, workspace: Manifest, root: string, signal?: AbortSignal) {
  const hasDependencies = checkDependencies(manifest)
  const manager = await detectPackageManager(root)
  if (typeof manifest.packageManager === 'string' && manifest.packageManager.split('@')[0] !== manager) {
    throw new Error(`The generated package declares ${manifest.packageManager}, but the workspace uses ${manager}.`)
  }

  // Bun removes the lockfile when the manifest has no dependencies.
  if (manager === 'bun' && !hasDependencies) {
    return undefined
  }

  const directory = await mkdtemp(join(tmpdir(), 'isox-package-lock-'))

  try {
    const packageManager = manifest.packageManager ?? workspace.packageManager
    await writeFile(join(directory, 'package.json'), JSON.stringify({
      ...manifest,
      packageManager
    }))
    const args = manager === 'yarn' ? await yarnInstallArgs(directory, signal) : installArgs[manager]
    await runManager(manager, args, directory, signal)
    const file = lockfiles[manager]

    return {
      file,
      contents: await readFile(join(directory, file))
    }
  } finally {
    await rm(directory, {
      recursive: true,
      force: true,
      maxRetries: 3
    })
  }
}
