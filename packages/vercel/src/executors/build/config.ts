import { lstatSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative, resolve, sep } from 'node:path'

import { commandArgs, flag, resolvePackageBin, resolveTarget } from '@isox-sh/plugin'

import type { ExecutorContext, ExecutorResult } from '@isox-sh/core'
import type { BuildOptions } from './build.executor'

// Vercel runs buildCommand through a shell. Pass paths and arguments via the environment.
const buildTargetScript = [
  'const { node, args, cwd } = JSON.parse(process.env.ISOX_VERCEL_BUILD)',
  "const result = require('node:child_process').spawnSync(node, args, { cwd, stdio: 'inherit' })",
  'if (result.error) throw result.error',
  'process.exitCode = result.status ?? 1',
].join('; ')

async function readVercelConfig(projectRoot: string, explicitConfig?: string): Promise<Record<string, unknown>> {
  const config = explicitConfig ?? join(projectRoot, 'vercel.json')
  try {
    const data = JSON.parse(await readFile(config, 'utf8'))
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new Error(`Vercel configuration must be a JSON object: ${config}`)
    }

    return data
  } catch (error) {
    if (explicitConfig || (error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error
    }
  }

  if (lstatSync(join(projectRoot, 'vercel.ts'), { throwIfNoEntry: false })) {
    throw new Error('Configure the build command, framework, and output directory in vercel.ts when using programmatic Vercel configuration.')
  }

  return {}
}

export async function prepareBuildConfig(
  { buildTarget, framework, outputPath, envVars }: BuildOptions,
  context: ExecutorContext,
  localConfig?: string,
) {
  const target = buildTarget ? resolveTarget(buildTarget, context, { includeOutputs: false }) : undefined
  const targetOutput = target?.options.outputPath
  const output = outputPath ?? (typeof targetOutput === 'string' && targetOutput.trim() ? targetOutput : undefined)
  if (!target && !framework && !output) {
    return { env: envVars }
  }

  const config = await readVercelConfig(context.projectRoot, localConfig)
  const env = { ...envVars }
  if (target) {
    const { project, targetName, target: command, configurationName } = target
    if ((project.name === context.projectName && targetName === context.commandName) || /^(?:@isox-sh\/)?vercel:/.test(command.executor)) {
      throw new Error('Vercel buildTarget must refer to an application build target.')
    }

    const executable = await resolvePackageBin('@isox-sh/cli', context.workspaceRoot, 'isox')
    const args = commandArgs(executable, 'run', `${project.name}:${targetName}`, flag('config', configurationName))

    config.buildCommand = `node -e "${buildTargetScript}"`
    config.installCommand ??= ''
    env.ISOX_VERCEL_BUILD = JSON.stringify({ node: process.execPath, args, cwd: context.workspaceRoot })
  }
  if (framework) {
    config.framework = framework === 'other' ? null : framework
  }
  if (output) {
    config.outputDirectory = relative(context.projectRoot, resolve(context.workspaceRoot, output)).split(sep).join('/') || '.'
  }

  return { config, env }
}

export async function withBuildConfig(
  config: Record<string, unknown>,
  run: (localConfig: string) => Promise<ExecutorResult>,
): Promise<ExecutorResult> {
  const directory = await mkdtemp(join(tmpdir(), 'isox-vercel-'))
  try {
    const localConfig = join(directory, 'vercel.json')
    await writeFile(localConfig, JSON.stringify(config))

    return await run(localConfig)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}
