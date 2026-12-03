import { readFile } from 'node:fs/promises'
import { delimiter, dirname, resolve } from 'node:path'

import { resolvePackageJson } from '@isox-sh/core'
import { runPackageBin } from '@isox-sh/plugin'

import type { ExecutorContext, ExecutorResult } from '@isox-sh/core'

export function templateDirectory(directory: string | undefined, context: ExecutorContext): string {
  if (directory !== undefined) {
    return resolve(context.projectRoot, directory)
  }

  if (typeof context.project.sourceRoot === 'string' && context.project.sourceRoot.trim()) {
    return resolve(context.workspaceRoot, context.project.sourceRoot)
  }

  return resolve(context.projectRoot, 'emails')
}

export async function runReactEmail(
  command: 'dev' | 'export',
  args: string[],
  context: ExecutorContext,
): Promise<ExecutorResult> {
  let env: NodeJS.ProcessEnv | undefined

  if (command === 'export') {
    const manifestPath = resolvePackageJson('react-email', context.projectRoot)
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
    if (manifest.dependencies?.['css-tree']) {
      // Tailwind exports require css-tree from the output directory, which may not see transitive dependencies.
      const cssTreeManifest = resolvePackageJson('css-tree', dirname(manifestPath))
      env = {
        ...process.env,
        NODE_PATH: [process.env.NODE_PATH, dirname(dirname(cssTreeManifest))].filter(Boolean).join(delimiter)
      }
    }
  }

  return runPackageBin('react-email', [command, ...args], {
    bin: 'email',
    cwd: context.projectRoot,
    env,
    output: 'pipe',
    signal: context.signal
  })
}
