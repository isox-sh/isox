import { copyFile, cp, lstat, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { runProcess } from '@isox-sh/core'
import { requireDirectory, resolveTarget } from '@isox-sh/plugin'

import type { CloudRunDeployOptions } from './options'
import type { ExecutorContext, ExecutorResult } from '@isox-sh/core'

interface DeploymentSource {
  source?: string
  dockerFile?: string
}

interface NamedContainer {
  container: string
}

export function deploymentName(name: string | undefined, projectName: string): string {
  if (name !== undefined) {
    return name
  }

  if (projectName.length > 49 || !/^[a-z](?:[a-z0-9-]*[a-z0-9])?$/.test(projectName)) {
    throw new Error('Specify a Cloud Run name with at most 49 lowercase letters, numbers, and hyphens.')
  }

  return projectName
}

export function validateContainerNames(container: string | undefined, sidecars: NamedContainer[]): void {
  const containers = [container, ...sidecars.map(sidecar => sidecar.container)]
  if (new Set(containers).size !== containers.length) {
    throw new Error('Each Cloud Run container must have a unique name.')
  }
}

function buildOutput(buildTarget: string, context: ExecutorContext): string {
  const visited = new Set<string>()
  let targetContext = context

  while (true) {
    const { project, targetName, configurationName, options, outputs } = resolveTarget(buildTarget, targetContext)
    const resolved = [project.name, targetName, configurationName].filter(Boolean).join(':')
    if (visited.has(resolved)) {
      throw new Error(`Circular Cloud Run buildTarget references: ${[...visited, resolved].join(' -> ')}.`)
    }

    visited.add(resolved)

    if (typeof options.outputPath === 'string' && options.outputPath.trim()) {
      return options.outputPath
    }

    if (outputs.length === 1) {
      return outputs[0]
    }

    if (typeof options.buildTarget !== 'string' || !options.buildTarget.trim()) {
      throw new Error(`Cloud Run build target "${resolved}" needs an outputPath or exactly one declared output directory. Configure source to select a directory explicitly.`)
    }

    buildTarget = options.buildTarget
    targetContext = {
      ...context,
      projectName: project.name,
      configurationName
    }
  }
}

export function resolveSource(options: CloudRunDeployOptions, context: ExecutorContext): DeploymentSource {
  const input = options.image ? undefined : options.source ?? buildOutput(options.buildTarget ?? 'build', context)
  const source = input !== undefined && !input.startsWith('gs://') ? resolve(context.workspaceRoot, input) : input

  const dockerFile = options.dockerFile && resolve(context.workspaceRoot, options.dockerFile)
  if (dockerFile && (!source || source.startsWith('gs://'))) {
    throw new Error('Cloud Run dockerFile requires a local source directory.')
  }

  return {
    source,
    dockerFile
  }
}

async function deploySource(
  source: string,
  dockerFile: string | undefined,
  deploy: (source: string) => Promise<ExecutorResult>,
): Promise<ExecutorResult> {
  if (source.startsWith('gs://')) {
    return deploy(source)
  }

  await requireDirectory(source, 'Cloud Run source')

  if (dockerFile === undefined || dockerFile === join(source, 'Dockerfile')) {
    return deploy(source)
  }

  const temporary = await mkdtemp(join(tmpdir(), 'isox-cloud-run-'))

  try {
    const stagedSource = join(temporary, 'source')
    await cp(await realpath(source), stagedSource, {
      recursive: true,
      verbatimSymlinks: true
    })
    if (!(await lstat(stagedSource)).isDirectory()) {
      throw new Error('Cloud Run source changed while it was being staged.')
    }

    const stagedDockerfile = join(stagedSource, 'Dockerfile')
    await rm(stagedDockerfile, { force: true })
    await copyFile(dockerFile, stagedDockerfile)

    return await deploy(stagedSource)
  } finally {
    await rm(temporary, {
      recursive: true,
      force: true
    })
  }
}

export async function runDeployment(
  { source, dockerFile }: DeploymentSource,
  dryRun: boolean | undefined,
  context: ExecutorContext,
  deployArgs: (source: string | undefined) => string[],
): Promise<ExecutorResult> {
  if (dryRun) {
    const args = deployArgs(source).map(arg => arg.replace(/^(--set-(?:env-vars|secrets)=).*/s, '$1[redacted]'))
    context.logger.info(`gcloud ${JSON.stringify(args)}`)

    return { success: true }
  }

  const run = (sourcePath: string | undefined) => runProcess('gcloud', deployArgs(sourcePath), {
    cwd: context.workspaceRoot,
    signal: context.signal,
    output: 'pipe',
  })

  return source === undefined ? run(undefined) : deploySource(source, dockerFile, run)
}
