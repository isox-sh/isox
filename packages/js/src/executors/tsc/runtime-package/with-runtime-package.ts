import { lstat, mkdir, mkdtemp, open, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'

import { outputPaths } from '@isox-sh/core'

import { collectAssets } from '../assets'
import { canonical, hash, inside, outputRoots, slash } from '../files'
import { readCompilerConfig, runtimeCompilerConfig } from './compiler-config'
import { rewriteImports } from './rewrite-imports'
import { runtimePackage } from './runtime-package'
import { writeYarnLock } from './yarn-lock'

import type { AssetPattern } from '../options'
import type { ExecutorContext, ExecutorResult } from '@isox-sh/core'

export interface RuntimePackageOptions {
  main: string
  outputPath: string
  dependencies?: Record<string, string>
}

export interface RuntimePackageOutput {
  stateFile: string
  assets: Map<string, Buffer>
  generate(emitted: ReadonlySet<string>): Promise<Map<string, Buffer>>
}

async function replaceDirectory(source: string, output: string, previous: string, retainBackup: () => void) {
  let replaced = false

  try {
    const entry = await lstat(output)
    if (!entry.isDirectory()) {
      throw new Error(`Standalone output must be a directory: ${output}.`)
    }

    await rename(output, previous)
    replaced = true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error
    }
  }

  try {
    await rename(source, output)
  } catch (error) {
    if (replaced) {
      try {
        await rename(previous, output)
      } catch (rollbackError) {
        retainBackup()
        throw new AggregateError([error, rollbackError], `Could not restore the previous artifact. It is still at ${previous}.`, { cause: rollbackError })
      }
    }

    throw error
  }
}

/** Stage the compiler output so a failed package build leaves the previous artifact usable. */
export async function withRuntimePackage(
  options: RuntimePackageOptions,
  context: ExecutorContext,
  config: string,
  assets: AssetPattern[] | undefined,
  build: (config: string, output: RuntimePackageOutput) => Promise<ExecutorResult>,
): Promise<ExecutorResult> {
  const { workspaceRoot: root, projectRoot: project } = context
  const main = await canonical(resolve(root, options.main))
  const output = resolve(root, options.outputPath)
  if (!inside(project, main) || !inside(root, config)) {
    throw new Error('The standalone entry must be inside its project and its tsConfig inside the workspace.')
  }

  const declared = outputPaths(context.command, relative(root, project), context.projectName)
  if (relative(root, output).split(sep).includes('.git') || !declared.some(path => resolve(root, path) === output)) {
    throw new Error('Declare the standalone outputPath in the build target’s outputs.')
  }

  const roots = await outputRoots({
    compilerOptions: { outDir: output },
    files: [main]
  }, config, context)
  const collected = await collectAssets({ assets }, context, output, roots)
  await mkdir(dirname(output), { recursive: true })
  const lockDirectory = join(root, '.isox', 'tsc', 'runtime-packages')
  if (await canonical(lockDirectory) !== lockDirectory) {
    throw new Error('Symlink in TypeScript output-state directory.')
  }

  await mkdir(lockDirectory, { recursive: true })
  const lockPath = join(lockDirectory, hash(output) + '.lock')
  const lock = await open(lockPath, 'wx')
  let scratch: string | undefined
  let keepScratch = false

  try {
    scratch = await mkdtemp(join(dirname(output), '.isox-standalone-'))
    const staged = join(scratch, 'artifact')
    const compilerConfig = runtimeCompilerConfig(config, main, root, staged)
    const generatedConfig = join(scratch, 'tsconfig.json')
    await writeFile(generatedConfig, JSON.stringify(compilerConfig))

    const metadata = join(scratch, 'metadata')
    const result = await build(generatedConfig, {
      stateFile: join(scratch, 'state', 'output.json'),
      assets: new Map([...collected].map(([file, content]) => [join(staged, relative(output, file)), content])),
      async generate(emitted) {
        const runtime = await runtimePackage(root, project)
        const sources = await rewriteImports({
          root,
          output: staged,
          emitted,
          compilerOptions: readCompilerConfig(generatedConfig).options,
          runtime
        })
        for (const [name, fallback] of Object.entries(options.dependencies ?? {})) {
          await runtime.require(name, main, fallback)
        }

        const entry = sources.get(main)
        if (!entry) {
          throw new Error('TypeScript did not emit the runtime package entry: ' + main)
        }

        const manifest = runtime.manifest(slash(relative(staged, entry)), context.projectName)
        const json = Buffer.from(JSON.stringify(manifest, null, 2) + '\n')
        const files = new Map([[join(staged, 'package.json'), json]])
        if (manifest.packageManager?.startsWith('yarn@')) {
          await mkdir(metadata)
          await writeFile(join(metadata, 'package.json'), json)
          for (const file of await writeYarnLock(metadata, manifest, context)) {
            files.set(join(staged, file.name), file.content)
          }
        }

        return files
      }
    })
    if (!result.success || context.signal?.aborted) {
      return { success: false }
    }

    await replaceDirectory(staged, output, join(scratch, 'previous'), () => {
      keepScratch = true
    })

    return { success: true }
  } finally {
    try {
      if (scratch && !keepScratch) {
        await rm(scratch, {
          recursive: true,
          force: true
        })
      }
    } finally {
      await lock.close()
      await rm(lockPath, { force: true })
    }
  }
}
