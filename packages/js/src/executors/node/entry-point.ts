import { extname, join, resolve } from 'node:path'

import { outputPaths } from '@isox-sh/core'
import ts from 'typescript'

import { existingFile, inside } from '../../helpers/files'
import { optionalManifest } from '../../helpers/package-manifest'

import type { ResolvedTarget } from '@isox-sh/plugin'

function tscOutput(workspaceRoot: string, build: ResolvedTarget): string {
  const { tsConfig } = build.options
  const configPath = typeof tsConfig === 'string'
    ? resolve(workspaceRoot, tsConfig)
    : join(build.projectRoot, 'tsconfig.json')
  const parsed = ts.getParsedCommandLineOfConfigFile(configPath, {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic(diagnostic) {
      throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))
    },
  })
  const options = parsed?.options

  if (!options?.outDir || options.noEmit || options.emitDeclarationOnly) {
    throw new Error(`js:node requires JavaScript output from ${configPath}.`)
  }

  return options.outDir
}

export async function resolveEntryPoint(workspaceRoot: string, build: ResolvedTarget, entryPoint?: string): Promise<string> {
  const tsc = /^(?:@isox-sh\/)?js:tsc$/.test(build.target.executor)
  const outputPath = tsc ? tscOutput(workspaceRoot, build) : build.options.outputPath

  if (entryPoint !== undefined) {
    const file = resolve(workspaceRoot, entryPoint)

    if (!await existingFile(file)) {
      throw new Error(`Compiled entry point does not exist: ${file}`)
    }

    return file
  }

  const { root, name } = build.project
  const outputs = typeof outputPath === 'string' && outputPath
    ? [outputPath]
    : outputPaths(build.target, root, name)

  if (outputs.length !== 1) {
    throw new Error('js:node needs a single build output directory or an explicit entryPoint.')
  }

  const directory = resolve(workspaceRoot, outputs[0])
  const manifest = await optionalManifest(join(directory, 'package.json'))
  const main = manifest?.main
  const extensions = ['.js', '.mjs', '.cjs']
  const candidates = typeof main === 'string' && main
    ? [main, ...(!extname(main) ? extensions.map(extension => main + extension) : [])]
    : ['index', 'main', 'src/index', 'src/main'].flatMap(base => extensions.map(extension => base + extension))

  for (const candidate of candidates) {
    const file = resolve(directory, candidate)

    if (inside(directory, file) && await existingFile(file)) {
      return file
    }
  }

  throw new Error(`No compiled entry point found in ${directory}. Set the output package.json main field or configure entryPoint.`)
}
