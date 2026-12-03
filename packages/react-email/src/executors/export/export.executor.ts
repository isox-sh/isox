import { realpath } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

import { booleanFlag, commandArgs, defineExecutor } from '@isox-sh/plugin'

import { runReactEmail, templateDirectory } from '../react-email'

export interface ExportOptions {
  directory?: string
  outputPath: string
  pretty?: boolean
  plainText?: boolean
}

function contains(directory: string, path: string): boolean {
  const entry = relative(directory, path)

  return entry !== '..' && !entry.startsWith(`..${sep}`) && !isAbsolute(entry)
}

async function physicalPath(path: string): Promise<string> {
  try {
    return await realpath(path)
  } catch (error) {
    const parent = dirname(path)
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || parent === path) {
      throw error
    }

    // The exporter can create a new directory under an existing symlinked parent.
    return join(await physicalPath(parent), basename(path))
  }
}

function requireSeparateOutput(output: string, templates: string, ...roots: string[]): void {
  if (contains(templates, output) || [templates, ...roots].some(root => contains(output, root))) {
    throw new Error('Choose a separate React Email output directory that does not overlap the templates or contain the project or workspace.')
  }
}

export default defineExecutor<ExportOptions>({
  schema: join(__dirname, 'export.schema.json'),
  async execute(options, context) {
    const directory = templateDirectory(options.directory, context)
    const output = resolve(context.workspaceRoot, options.outputPath)

    // React Email replaces the output directory on each export.
    requireSeparateOutput(output, directory, context.projectRoot, context.workspaceRoot)
    const paths = await Promise.all([output, directory, context.projectRoot, context.workspaceRoot].map(physicalPath))
    const [physicalOutput, physicalTemplates, ...physicalRoots] = paths
    requireSeparateOutput(physicalOutput, physicalTemplates, ...physicalRoots)

    const args = commandArgs(
      '--dir', directory, '--outDir', output, booleanFlag('pretty', options.pretty), booleanFlag('plainText', options.plainText)
    )

    return runReactEmail('export', args, context)
  }
})
