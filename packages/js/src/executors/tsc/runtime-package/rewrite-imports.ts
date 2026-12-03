import { readFile, writeFile } from 'node:fs/promises'
import { isBuiltin } from 'node:module'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

import ts from 'typescript'

import { canonical, existingFile, inside, slash } from '../files'

import type { RuntimePackage } from './runtime-package'

const javascript = /\.[cm]?jsx?$/
const nodeModules = /(?:^|[/\\])node_modules[/\\]/

function specifierPath(from: string, to: string) {
  const path = slash(relative(dirname(from), to))

  return path.startsWith('.') ? path : `./${path}`
}

async function sourceFor(output: string, outDir: string, workspaceRoot: string) {
  const source = resolve(workspaceRoot, relative(outDir, output))
  const candidates = /\.cjs$/.test(source) ? ['.cts', '.cjs'] : /\.mjs$/.test(source) ? ['.mts', '.mjs'] : ['.ts', '.tsx', '.js', '.jsx']

  for (const extension of candidates) {
    const file = source.replace(javascript, extension)
    if (await existingFile(file)) {
      return canonical(file)
    }
  }

  throw new Error(`Cannot find the workspace source for compiler output: ${output}.`)
}

interface ImportReference {
  literal: ts.StringLiteralLike
  call: ts.CallExpression
  dynamic: boolean
}

interface Edit {
  start: number
  end: number
  value: string
}

function imports(file: ts.SourceFile, source: string) {
  const references: ImportReference[] = []
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const expression = node.expression
      const dynamic = expression.kind === ts.SyntaxKind.ImportKeyword
      const required = ts.isIdentifier(expression) && expression.text === 'require'
      const resolve = ts.isPropertyAccessExpression(expression) && ts.isIdentifier(expression.expression)
        && expression.expression.text === 'require' && expression.name.text === 'resolve'
      const literal = node.arguments[0]
      if (dynamic || required || resolve) {
        if (!literal || !ts.isStringLiteralLike(literal)) {
          throw new Error(`Standalone builds require literal module specifiers in ${source}.`)
        }

        references.push({
          literal,
          call: node,
          dynamic
        })
      }
    }

    ts.forEachChild(node, visit)
  }

  visit(file)

  return references
}

function barePackage(specifier: string) {
  return specifier.startsWith('@') ? specifier.split('/').slice(0, 2).join('/') : specifier.split('/')[0]
}

interface RewriteOptions {
  root: string
  output: string
  emitted: ReadonlySet<string>
  compilerOptions: ts.CompilerOptions
  runtime: RuntimePackage
}

export async function rewriteImports({ root, output, emitted, compilerOptions, runtime }: RewriteOptions) {
  const sources = new Map<string, string>()
  for (const file of [...emitted].filter(file => javascript.test(file))) {
    sources.set(await sourceFor(file, output, root), file)
  }

  const resolver = ts.createModuleResolutionCache(root, path => ts.sys.useCaseSensitiveFileNames ? path : path.toLowerCase(), compilerOptions)
  for (const [source, file] of sources) {
    const code = await readFile(file, 'utf8')
    const parsed = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
    if (ts.isExternalModule(parsed) || /\.(?:mjs|jsx)$/.test(file)) {
      throw new Error(`Standalone builds require CommonJS output. Check the package type and JSX setting for ${source}.`)
    }

    const edits: Edit[] = []
    for (const { literal, call, dynamic } of imports(parsed, source)) {
      const specifier = literal.text
      if (isBuiltin(specifier)) {
        continue
      }

      let target: string | undefined
      const resolution = ts.resolveModuleName(specifier, source, compilerOptions, ts.sys, resolver, undefined, dynamic ? ts.ModuleKind.ESNext : ts.ModuleKind.CommonJS).resolvedModule
      const local = resolution && await canonical(resolution.resolvedFileName)
      if (local && inside(root, local) && !nodeModules.test(local)) {
        target = sources.get(local) ?? join(output, relative(root, local))
        if (!emitted.has(target)) {
          throw new Error(`Workspace import ${specifier} in ${source} has no emitted file.`)
        }
      }

      if (target) {
        edits.push({
          start: literal.getStart(parsed),
          end: literal.getEnd(),
          value: JSON.stringify(specifierPath(file, target))
        })
        if (dynamic && target.endsWith('.json') && call.arguments.length === 1) {
          edits.push({
            start: literal.getEnd(),
            end: literal.getEnd(),
            value: ', { with: { type: "json" } }'
          })
        }
      } else if (specifier.startsWith('.') || specifier.startsWith('#') || isAbsolute(specifier) || /^[a-z][a-z\d+.-]*:/i.test(specifier)) {
        throw new Error(`Standalone build cannot resolve local import ${specifier} from ${source}.`)
      } else {
        await runtime.require(barePackage(specifier), source)
      }
    }

    if (edits.length) {
      let rewritten = code
      for (const { start, end, value } of edits.sort((a, b) => b.start - a.start)) {
        rewritten = rewritten.slice(0, start) + value + rewritten.slice(end)
      }

      await writeFile(file, rewritten)
    }
  }

  return sources
}
