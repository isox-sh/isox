import { dirname, join, resolve } from 'node:path'

import ts from 'typescript'

import { optionalManifest } from '../../../helpers/package-manifest'

export async function assertCommonJsEntry(main: string, root: string): Promise<void> {
  if (/\.m[jt]s$/.test(main)) {
    throw new Error(`Standalone builds require a CommonJS entry: ${main}.`)
  }

  if (/\.c[jt]s$/.test(main)) {
    return
  }

  for (let directory = dirname(main);; directory = dirname(directory)) {
    const manifest = await optionalManifest(join(directory, 'package.json'))
    if (manifest?.type === 'module') {
      throw new Error(`Standalone builds require a CommonJS entry: ${main}. Use a .cts entry or a CommonJS package.`)
    }

    if (manifest || directory === root) {
      return
    }
  }
}

export function readCompilerConfig(file: string): ts.ParsedCommandLine {
  const fail = (diagnostic: ts.Diagnostic): never => {
    throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))
  }

  const parsed = ts.getParsedCommandLineOfConfigFile(file, {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: fail
  })!
  const error = parsed.errors.find(diagnostic => ![18002, 18003].includes(diagnostic.code))

  if (error) {
    fail(error)
  }

  return parsed
}

export function runtimeCompilerConfig(tsConfig: string, main: string, root: string, output: string) {
  const parsed = readCompilerConfig(tsConfig)
  const base = parsed.options.baseUrl ?? (typeof parsed.options.pathsBasePath === 'string'
    ? parsed.options.pathsBasePath
    : dirname(tsConfig))
  const paths = Object.fromEntries(Object.entries(parsed.options.paths ?? {}).map(([alias, values]) => [
    alias, values.map(value => resolve(base, value))
  ]))

  // TS7 removed baseUrl. Keep its fallback while anchoring explicit aliases to their old base.
  if (parsed.options.baseUrl && !Object.hasOwn(paths, '*')) {
    paths['*'] = [join(base, '*')]
  }

  return {
    extends: tsConfig,
    files: [main, ...parsed.fileNames.filter(file => /\.d\.[cm]?ts$/.test(file))],
    include: [],
    references: [],
    compilerOptions: {
      baseUrl: null,
      paths,
      module: 'nodenext',
      moduleResolution: 'nodenext',
      rootDir: root,
      outDir: output,
      outFile: null,
      declarationDir: null,
      declaration: false,
      declarationMap: false,
      // The emitted module specifiers are rewritten before the directory moves.
      sourceMap: false,
      inlineSourceMap: false,
      inlineSources: false,
      noEmit: false,
      emitDeclarationOnly: false,
      composite: false,
      incremental: false,
      tsBuildInfoFile: null
    }
  }
}
