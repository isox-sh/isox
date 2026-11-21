import { readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'

import { resolvePackageJson, runProcess } from '@isox-sh/core'

import type { RunProcessOptions } from '@isox-sh/core'

/** Resolve an installed npm package's Node.js executable without invoking a shell. */
export async function resolvePackageBin(packageName: string, resolveFrom: string, bin = packageName.split('/').at(-1)!): Promise<string> {
  let manifestPath: string

  try {
    manifestPath = resolvePackageJson(packageName, resolveFrom)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'MODULE_NOT_FOUND') {
      throw error
    }

    throw new Error(`Install ${packageName} where it can be resolved from ${resolveFrom}.`, { cause: error })
  }

  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
  const bins = manifest?.bin
  const executable: unknown = typeof bins === 'string'
    ? bin === packageName.split('/').at(-1) ? bins : undefined
    : bins && Object.hasOwn(bins, bin) ? bins[bin] : undefined

  if (typeof executable !== 'string' || !executable.trim()) {
    throw new Error(`Package ${packageName} does not declare a "${bin}" executable.`)
  }

  return resolve(dirname(manifestPath), executable)
}

export interface RunPackageBinOptions extends Omit<RunProcessOptions, 'shell'> {
  bin?: string
  /** Directory to resolve the package from. Defaults to the process working directory supplied in cwd. */
  resolveFrom?: string
}

export async function runPackageBin(
  packageName: string,
  args: string[],
  { bin, resolveFrom, ...options }: RunPackageBinOptions,
) {
  const executable = await resolvePackageBin(packageName, resolveFrom ?? options.cwd, bin)

  return runProcess(process.execPath, [executable, ...args], {
    ...options,
    shell: false
  })
}
